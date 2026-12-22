import { Router } from "express";
import {
  activate,
  create,
  deactivate,
  getById,
  list,
  update,
} from "../controllers/supplierController";
import { getBySupplier as getSupplierPurchases } from "../controllers/purchaseController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const supplierRoutes = Router();

supplierRoutes.use(authMiddleware);
supplierRoutes.use(companyMiddleware);

supplierRoutes.post("/", create);
supplierRoutes.get("/", list);
supplierRoutes.get("/:id", getById);
supplierRoutes.put("/:id", update);
supplierRoutes.patch("/:id/deactivate", deactivate);
supplierRoutes.patch("/:id/activate", activate);
supplierRoutes.get("/:id/purchases", getSupplierPurchases);

export default supplierRoutes;
