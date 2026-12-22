import { Router } from "express";
import {
  activate,
  create,
  deactivate,
  getById,
  list,
  update,
} from "../controllers/categoryController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const categoryRoutes = Router();

categoryRoutes.use(authMiddleware);
categoryRoutes.use(companyMiddleware);

categoryRoutes.post("/", create);
categoryRoutes.get("/", list);
categoryRoutes.get("/:id", getById);
categoryRoutes.put("/:id", update);
categoryRoutes.patch("/:id/deactivate", deactivate);
categoryRoutes.patch("/:id/activate", activate);

export default categoryRoutes;
