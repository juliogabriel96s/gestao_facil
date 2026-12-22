import { Router } from "express";
import {
  cancel,
  create,
  createPayment,
  finalize,
  getById,
  getPayments,
  list,
  update,
} from "../controllers/saleController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const saleRoutes = Router();

saleRoutes.use(authMiddleware);
saleRoutes.use(companyMiddleware);

saleRoutes.post("/", create);
saleRoutes.get("/", list);
saleRoutes.get("/:id", getById);
saleRoutes.put("/:id", update);
saleRoutes.patch("/:id/finalize", finalize);
saleRoutes.patch("/:id/cancel", cancel);
saleRoutes.post("/:id/payments", createPayment);
saleRoutes.get("/:id/payments", getPayments);

export default saleRoutes;
