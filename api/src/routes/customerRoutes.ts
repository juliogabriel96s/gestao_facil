import { Router } from "express";
import {
  activate,
  create,
  deactivate,
  getById,
  getPurchases,
  list,
  update,
} from "../controllers/customerController";
import { getByCustomer as getCustomerSales } from "../controllers/saleController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const customerRoutes = Router();

customerRoutes.use(authMiddleware);
customerRoutes.use(companyMiddleware);

customerRoutes.post("/", create);
customerRoutes.get("/", list);
customerRoutes.get("/:id", getById);
customerRoutes.put("/:id", update);
customerRoutes.patch("/:id/deactivate", deactivate);
customerRoutes.patch("/:id/activate", activate);
customerRoutes.get("/:id/purchases", getPurchases);
customerRoutes.get("/:id/sales", getCustomerSales);

export default customerRoutes;
