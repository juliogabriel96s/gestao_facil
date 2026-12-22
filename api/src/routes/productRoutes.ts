import { Router } from "express";
import {
  activate,
  create,
  deactivate,
  getById,
  list,
  update,
} from "../controllers/productController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const productRoutes = Router();

productRoutes.use(authMiddleware);
productRoutes.use(companyMiddleware);

productRoutes.post("/", create);
productRoutes.get("/", list);
productRoutes.get("/:id", getById);
productRoutes.put("/:id", update);
productRoutes.patch("/:id/deactivate", deactivate);
productRoutes.patch("/:id/activate", activate);

export default productRoutes;
