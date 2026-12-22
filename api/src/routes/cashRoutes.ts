import { Router } from "express";
import {
  close,
  createRegister,
  current,
  getSessionById,
  listMovements,
  listRegisters,
  listSessions,
  open,
  supply,
  withdraw,
} from "../controllers/cashController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const cashRoutes = Router();

cashRoutes.use(authMiddleware);
cashRoutes.use(companyMiddleware);

cashRoutes.post("/registers", createRegister);
cashRoutes.get("/registers", listRegisters);
cashRoutes.post("/open", open);
cashRoutes.get("/current", current);
cashRoutes.post("/withdrawals", withdraw);
cashRoutes.post("/supplies", supply);
cashRoutes.post("/close", close);
cashRoutes.get("/sessions", listSessions);
cashRoutes.get("/sessions/:id", getSessionById);
cashRoutes.get("/movements", listMovements);

export default cashRoutes;
