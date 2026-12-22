import { Router } from "express";
import {
  cancel,
  confirm,
  create,
  getById,
  getItems,
  list,
  receive,
  update,
} from "../controllers/purchaseController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const purchaseRoutes = Router();

purchaseRoutes.use(authMiddleware);
purchaseRoutes.use(companyMiddleware);

purchaseRoutes.post("/", create);
purchaseRoutes.get("/", list);
purchaseRoutes.get("/:id", getById);
purchaseRoutes.put("/:id", update);
purchaseRoutes.patch("/:id/confirm", confirm);
purchaseRoutes.patch("/:id/receive", receive);
purchaseRoutes.patch("/:id/cancel", cancel);
purchaseRoutes.get("/:id/items", getItems);

export default purchaseRoutes;
