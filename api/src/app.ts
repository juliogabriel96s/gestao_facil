import express from "express";
import cors from "cors";
import authRoutes from "./routes/authRoutes";
import companyRoutes from "./routes/companyRoutes";
import categoryRoutes from "./routes/categoryRoutes";
import productRoutes from "./routes/productRoutes";
import stockMovementRoutes from "./routes/stockMovementRoutes";
import customerRoutes from "./routes/customerRoutes";
import supplierRoutes from "./routes/supplierRoutes";
import purchaseRoutes from "./routes/purchaseRoutes";
import saleRoutes from "./routes/saleRoutes";
import cashRoutes from "./routes/cashRoutes";
import financialRoutes from "./routes/financialRoutes";
import type { ErrorRequestHandler } from "express";

const app = express();

app.use(cors());
app.use(express.json());
app.use(["/api/cash", "/api/sales"], (req, res, next) => {
  const key = req.get("Idempotency-Key");
  if (key !== undefined && !/^[a-zA-Z0-9._:-]{1,128}$/.test(key)) {
    res.status(400).json({ error: "Idempotency-Key inválida." });
    return;
  }
  next();
});

app.get("/", (_req, res) => {
  res.json({
    message: "Bem-vindo à API do Gestão Fácil!"
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/companies", companyRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/stock", stockMovementRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/suppliers", supplierRoutes);
app.use("/api/purchases", purchaseRoutes);
app.use("/api/sales", saleRoutes);
app.use("/api/cash", cashRoutes);
app.use("/api/financial", financialRoutes);
const financialErrorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof URIError || error?.type === "entity.parse.failed" || error?.type === "entity.too.large") {
    res.status(400).json({ error: "Requisição inválida." });
    return;
  }
  res.status(500).json({ error: "Erro interno do servidor." });
};
app.use("/api/sales/:id/finalize", financialErrorHandler);
app.use("/api/sales/:id/cancel", financialErrorHandler);
app.use("/api/financial", financialErrorHandler);
app.use("/api/purchases/:id/receive", financialErrorHandler);

export default app;
