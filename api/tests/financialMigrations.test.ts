import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { PrismaClient } from "../src/generated/prisma/client";

const foundation = "20261223000000_financial_foundation";
const source = resolve("prisma/migrations");
const cli = resolve("node_modules/prisma/build/index.js");

for (const database of ["gf_finance_clean", "gf_finance_upgrade"]) {
  test("Migrations financeiras em " + database, {
    skip: process.env.FINANCIAL_MIGRATIONS !== "1",
  }, async t => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    assert.ok(url.protocol === "postgresql:" && url.host === "127.0.0.1:56743"
      && url.pathname === "/postgres" && url.search === "?schema=public"
      && !url.password && !url.hash, "Origem de teste inválida");
    url.pathname = "/" + database;
    const db = new PrismaClient({ datasourceUrl: url.href });
    t.after(async () => { await db.$disconnect(); });

    async function verifyTarget() {
      const [row] = await db.$queryRaw<{ directory: string }[]>`
        SELECT current_setting('data_directory') AS directory
        WHERE current_database() = ${database} AND current_schema() = 'public'
          AND inet_server_addr() = '127.0.0.1'::inet AND inet_server_port() = 56743
      `;
      assert.ok(row && /[/\\]gf-receive-financial-[a-z0-9-]+$/i.test(row.directory),
        "Exige o cluster temporário reservado ao Financeiro");
    }
    await verifyTarget();
    const tables = await db.$queryRaw`SELECT 1 FROM pg_tables WHERE schemaname = 'public'`;
    assert.deepEqual(tables, [], "Exige banco vazio. Não faça reset.");

    // Uma cópia isolada do histórico permite testar o ponto de atualização sem
    // renomear, ocultar ou alterar migrations no repositório.
    const root = resolve(tmpdir());
    const work = mkdtempSync(join(root, "gf-migrations-"));
    t.after(async () => {
      assert.equal(dirname(work), root);
      assert.ok(work.startsWith(join(root, "gf-migrations-")));
      // No Windows, o diretório pode ficar ocupado logo após a saída do Prisma.
      await rm(work, { recursive: true, maxRetries: 8, retryDelay: 250 });
    });
    const migrations = join(work, "migrations");
    mkdirSync(migrations);
    copyFileSync(resolve("prisma/schema.prisma"), join(work, "schema.prisma"));
    copyFileSync(join(source, "migration_lock.toml"), join(migrations, "migration_lock.toml"));
    const versions = readdirSync(source).filter(v => /^\d{14}_/.test(v) && v <= foundation).sort();
    assert.equal(versions.length, 9);
    assert.equal(versions[8], foundation);

    async function deploy(steps: string[], count: number) {
      await verifyTarget();
      for (const step of steps) {
        mkdirSync(join(migrations, step));
        copyFileSync(join(source, step, "migration.sql"), join(migrations, step, "migration.sql"));
      }
      const result = spawnSync(process.execPath, [cli, "migrate", "deploy", "--schema", "schema.prisma"], {
        cwd: work, env: { ...process.env, DATABASE_URL: url.href }, timeout: 90000,
      });
      assert.equal(result.status, 0, "Falha ao aplicar migrations no banco descartável");
      const applied = await db.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
      `;
      assert.deepEqual(applied.map(row => row.migration_name), versions.slice(0, count));
    }

    if (database === "gf_finance_clean") {
      await deploy(versions, 9);
    } else {
      await deploy(versions.slice(0, 8), 8);
      await verifyTarget();
      const company = await db.company.create({ data: { name: "Loja anterior" } });
      const companyId = company.id;
      const supplier = await db.supplier.create({ data: { companyId, name: "Fornecedor anterior" } });
      const customer = await db.customer.create({ data: { companyId, name: "Cliente anterior" } });
      const product = await db.product.create({ data: {
        companyId, name: "Produto anterior", stock: "3.125", salePrice: "15.50",
      } });
      await deploy([foundation], 9);
      assert.deepEqual(await db.company.findUnique({ where: { id: companyId } }), company);
      assert.deepEqual(await db.supplier.findUnique({ where: { id: supplier.id } }), supplier);
      assert.deepEqual(await db.customer.findUnique({ where: { id: customer.id } }), customer);
      assert.deepEqual(await db.product.findUnique({ where: { id: product.id } }), product);
    }
    const counts = await Promise.all([
      db.financialEntry.count(), db.financialCategory.count(), db.financialAccount.count(),
      db.financialInstallmentGroup.count(), db.financialTransaction.count(), db.financialRequest.count(),
    ]);
    assert.deepEqual(counts, [0, 0, 0, 0, 0, 0]);
    const [objects] = await db.$queryRaw<{ checks: number; links: number; indexes: number; triggers: number }[]>`
      SELECT
        count(*) FILTER (WHERE contype = 'c')::int AS checks,
        count(*) FILTER (WHERE contype = 'f' AND confdeltype = 'r')::int AS links,
        (SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public'
          AND indexname IN ('CashSession_one_open','FinancialCategory_normalized_name_key')) AS indexes,
        (SELECT count(*)::int FROM pg_trigger WHERE tgname = 'FinancialTransaction_immutable'
          AND tgenabled = 'O') AS triggers
      FROM pg_constraint
      WHERE convalidated AND conrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'Financial%')
    `;
    assert.deepEqual(objects, { checks: 13, links: 20, indexes: 2, triggers: 1 });
    const cashCheck = await db.$queryRaw<{ conname: string }[]>`
      SELECT conname FROM pg_constraint WHERE conname = 'CashMovement_positive' AND convalidated
    `;
    assert.equal(cashCheck.length, 1);
  });
}
