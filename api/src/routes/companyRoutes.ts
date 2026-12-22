import { Router } from "express";
import {
  activate,
  create,
  deactivate,
  getById,
  list,
  update,
} from "../controllers/companyController";
import { authMiddleware } from "../middlewares/authMiddleware";

const companyRoutes = Router();

companyRoutes.use(authMiddleware);

companyRoutes.post("/", create);
companyRoutes.get("/", list);
companyRoutes.get("/:id", getById);
companyRoutes.put("/:id", update);
companyRoutes.patch("/:id/deactivate", deactivate);
companyRoutes.patch("/:id/activate", activate);

export default companyRoutes;
