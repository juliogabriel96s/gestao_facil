import { Router } from "express";
import {
  getLowStock,
  getMovementById,
  getProductHistory,
  listMovements,
  registerAdjustment,
  registerEntry,
  registerExit,
} from "../controllers/stockMovementController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const stockMovementRoutes = Router();

stockMovementRoutes.use(authMiddleware);
stockMovementRoutes.use(companyMiddleware);

stockMovementRoutes.post("/movements/entry", registerEntry);
stockMovementRoutes.post("/movements/exit", registerExit);
stockMovementRoutes.post("/movements/adjustment", registerAdjustment);

stockMovementRoutes.get("/movements", listMovements);
stockMovementRoutes.get("/movements/:id", getMovementById);
stockMovementRoutes.get("/products/:productId/movements", getProductHistory);
stockMovementRoutes.get("/low-stock", getLowStock);

export default stockMovementRoutes;
