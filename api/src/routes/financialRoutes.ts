import { Router } from "express";
import { handle, handlePayable } from "../controllers/financialController";
import { authMiddleware } from "../middlewares/authMiddleware";
import { companyMiddleware } from "../middlewares/companyMiddleware";

const routes = Router();
routes.use(authMiddleware, companyMiddleware);

for (const [path, resource] of [["/categories", "category"], ["/accounts", "account"]] as const) {
  routes.post(path, handle(resource, "create"));
  routes.get(path, handle(resource, "list"));
  routes.get(path + "/:id", handle(resource, "details"));
  routes.put(path + "/:id", handle(resource, "update"));
  routes.patch(path + "/:id/activate", handle(resource, "activate"));
  routes.patch(path + "/:id/deactivate", handle(resource, "deactivate"));
}

routes.post("/payables", handlePayable("create"));
routes.get("/payables", handlePayable("list"));
routes.get("/payables/:id", handlePayable("details"));
routes.put("/payables/:id", handlePayable("update"));
routes.patch("/payables/:id/cancel", handlePayable("cancel"));

export default routes;
