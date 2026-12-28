import db from "../config/database";
import { Prisma, type FinancialEntryType, type FinancialEntryStatus, type FinancialTransactionType } from "../generated/prisma/client";
import type { Filters, Report } from "../utils/financialReportValidators";

const sql = Prisma.sql;
type Tx = Prisma.TransactionClient;
export interface Aggregate {
  key: string | null;
  direction: FinancialEntryType;
  event: FinancialEntryStatus | FinancialTransactionType;
  age: "past" | "today" | "future" | null;
  amount: string;
  settled: string;
  count: bigint;
  name: string | null;
  kind: string | null;
  active: boolean | null;
  groups: bigint;
}

export function snapshot<T>(read: (tx: Tx) => Promise<T>) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return read(tx);
  }, { isolationLevel: "RepeatableRead" });
}

export async function visible(tx: Tx, companyId: string, f: Filters) {
  if (f.categoryId && !await tx.financialCategory.findFirst({
    where: { companyId, id: f.categoryId }, select: { id: true },
  })) return false;
  if (f.financialAccountId && !await tx.financialAccount.findFirst({
    where: { companyId, id: f.financialAccountId }, select: { id: true },
  })) return false;
  return true;
}

function scope(company: string, f: Filters) {
  return sql`e."companyId" = ${company}
    ${f.categoryId ? sql`AND e."categoryId" = ${f.categoryId}` : Prisma.empty}
    ${f.origin ? sql`AND e.origin = ${f.origin}::"FinancialEntryOrigin"` : Prisma.empty}
    ${f.type ? sql`AND e.type = ${f.type}::"FinancialEntryType"` : Prisma.empty}`;
}
// A posição atual exige o histórico inteiro, inclusive eventos fora do período.
export async function inconsistentPosition(tx: Tx, company: string, f: Filters) {
  const mismatch = await tx.$queryRaw<{ invalid: boolean }[]>`
    SELECT true AS invalid FROM "FinancialEntry" e
    LEFT JOIN "FinancialTransaction" t ON t."companyId"=e."companyId" AND t."financialEntryId"=e.id
    WHERE ${scope(company, f)}
    GROUP BY e.id
    HAVING e."settledAmount" <> coalesce(sum(CASE WHEN t.type='REVERSAL' THEN -t.amount ELSE t.amount END),0)
    LIMIT 1`;
  return mismatch.length > 0;
}

const pending = sql`e.status IN ('OPEN','PARTIALLY_SETTLED') AND e."originalAmount" > e."settledAmount"`;
const categoryJoin = sql`JOIN "FinancialCategory" c ON c.id=e."categoryId"
  AND c."companyId"=e."companyId" AND c.type=e.type`;
const emptyFields = sql`NULL::text, NULL::text, NULL::boolean`;
const dimensions = {
  category: sql`c.id, c.name, c.type::text, c.active`,
  account: sql`a.id, a.name, a.type::text, a.active`,
};
function bucket(date: Prisma.Sql, f: Filters) {
  return sql`to_char(${date}, ${f.groupBy === "DAY" ? "YYYY-MM-DD" : "YYYY-MM"})`;
}

function entries(company: string, report: Report, f: Filters) {
  const due = sql`e."dueDate"`;
  let dimension = sql`'position'::text, NULL::text, NULL::text, NULL::boolean`;
  let condition = Prisma.empty;
  let age = sql`NULL::text`;
  if (report === "summary") {
    age = sql`CASE WHEN ${due} < ${f.today}::date THEN 'past'
      WHEN ${due} = ${f.today}::date THEN 'today' ELSE 'future' END`;
  } else if (report === "categories") {
    dimension = dimensions.category;
    condition = sql`AND e."issueDate" BETWEEN ${f.startDate}::date AND ${f.endDate}::date`;
  } else {
    const earlier = sql`${due} < LEAST(${f.today}::date, ${f.startDate}::date)`;
    const range = sql`${due} BETWEEN ${f.startDate}::date AND ${f.endDate}::date`;
    if (report === "projected") {
      dimension = sql`CASE WHEN ${earlier} THEN 'prior' ELSE ${bucket(due, f)} END, ${emptyFields}`;
      condition = sql`AND ${pending} AND (${range} OR ${earlier})`;
    } else condition = sql`AND ${pending} AND ${range}`;
  }
  return sql`SELECT ${dimension}, e.type, e.status::text, ${age}, e."originalAmount", e."settledAmount"
    FROM "FinancialEntry" e ${report === "categories" ? categoryJoin : Prisma.empty}
    WHERE ${scope(company, f)} ${condition}`;
}

function movements(company: string, report: Report, f: Filters) {
  const local = sql`t."transactionDate" AT TIME ZONE 'America/Fortaleza'`;
  const dimension = report === "categories" ? dimensions.category
    : report === "accounts" ? dimensions.account : sql`${bucket(local, f)}, ${emptyFields}`;
  return sql`SELECT ${dimension}, e.type, t.type::text, NULL::text, t.amount, 0::numeric
    FROM "FinancialTransaction" t
    JOIN "FinancialEntry" e ON e.id=t."financialEntryId" AND e."companyId"=t."companyId"
    ${report === "categories" ? categoryJoin : Prisma.empty}
    ${report === "accounts" ? sql`JOIN "FinancialAccount" a ON a.id=t."financialAccountId"
      AND a."companyId"=t."companyId"` : Prisma.empty}
    WHERE ${scope(company, f)}
      AND t."transactionDate" >= (${f.startDate}::date::timestamp AT TIME ZONE 'America/Fortaleza')
      AND t."transactionDate" < ((${f.endDate}::date + 1)::timestamp AT TIME ZONE 'America/Fortaleza')
      ${f.financialAccountId ? sql`AND t."financialAccountId" = ${f.financialAccountId}` : Prisma.empty}
      ${f.paymentMethod ? sql`AND t."paymentMethod" = ${f.paymentMethod}::"PaymentMethod"` : Prisma.empty}
      ${f.accountType ? sql`AND a.type = ${f.accountType}::"FinancialAccountType"` : Prisma.empty}`;
}

// UNION ALL mantém emissão e movimento independentes. A linha sem chave
// consolida todas as páginas. Só os grupos da página atravessam a conexão.
export function aggregate(tx: Tx, company: string, report: Report, f: Filters) {
  const sources = [];
  if (report !== "accounts" && report !== "realized") sources.push(entries(company, report, f));
  if (report !== "upcoming" && report !== "projected") sources.push(movements(company, report, f));
  const catalog = report === "categories" || report === "accounts";
  const order = report === "categories" ? sql`kind, name, key` : sql`name, key`;
  const offset = (f.page - 1) * f.limit;
  return tx.$queryRaw<Aggregate[]>`
    WITH facts(key,name,kind,active,direction,event,age,amount,settled) AS (
      ${Prisma.join(sources, " UNION ALL ")}
    ), grouped AS (
      SELECT key,name,kind,active,direction,event,age,
        trunc(sum(amount)*100)::text AS amount, trunc(sum(settled)*100)::text AS settled, count(*) AS count
      FROM facts GROUP BY direction,event,age,
        ${catalog ? sql`GROUPING SETS ((key,name,kind,active),())` : sql`key,name,kind,active`}
    )
    ${catalog ? sql`, ranked AS (
      SELECT *, dense_rank() OVER (ORDER BY ${order}) AS pos FROM grouped
    ), counted AS (
      SELECT *, max(pos) OVER () - 1 AS groups FROM ranked
    ) SELECT * FROM counted WHERE key IS NULL OR pos BETWEEN ${offset + 1} AND ${offset + f.limit}
      ORDER BY pos` : sql`SELECT *, 0::bigint AS groups FROM grouped`}`;
}

export interface Due {
  id: string;
  type: FinancialEntryType;
  origin: string;
  description: string;
  category: { id: string; name: string };
  customer: { id: string; name: string } | null;
  supplier: { id: string; name: string } | null;
  dueDate: string;
  originalAmount: string;
  settledAmount: string;
  pendingAmount: string;
  status: FinancialEntryStatus;
  installmentGroupId: string | null;
  installmentNumber: number;
  daysUntilDue: number;
}
export function upcoming(tx: Tx, company: string, f: Filters) {
  return tx.$queryRaw<Due[]>`SELECT e.id, e.type, e.origin, e.description,
    json_build_object('id',c.id,'name',c.name) AS category,
    CASE WHEN u.id IS NOT NULL THEN json_build_object('id',u.id,'name',u.name) END AS customer,
    CASE WHEN s.id IS NOT NULL THEN json_build_object('id',s.id,'name',s.name) END AS supplier,
    to_char(e."dueDate",'YYYY-MM-DD') AS "dueDate", e."originalAmount"::text, e."settledAmount"::text,
    (e."originalAmount"-e."settledAmount")::text AS "pendingAmount", e.status,
    e."installmentGroupId", e."installmentNumber", e."dueDate"-${f.today}::date AS "daysUntilDue"
    FROM "FinancialEntry" e ${categoryJoin}
    LEFT JOIN "Customer" u ON u.id=e."customerId" AND u."companyId"=e."companyId"
    LEFT JOIN "Supplier" s ON s.id=e."supplierId" AND s."companyId"=e."companyId"
    WHERE ${scope(company,f)} AND ${pending} AND e."dueDate" BETWEEN ${f.startDate}::date AND ${f.endDate}::date
    ORDER BY e."dueDate", e.id LIMIT ${f.limit} OFFSET ${(f.page-1)*f.limit}`;
}
