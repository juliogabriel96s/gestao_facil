import { Router } from "express";
import { handleGroup } from "../controllers/installmentController";
import { handle, handleEntry } from "../controllers/financialController";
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

for (const [path, type] of [["/payables", "PAYABLE"], ["/receivables", "RECEIVABLE"]] as const) {
  const groups = path + "/installments";
  routes.post(groups, handleGroup(type, "create"));
  routes.get(groups, handleGroup(type, "list"));
  routes.get(groups + "/:id", handleGroup(type, "details"));
  routes.patch(groups + "/:id/cancel", handleGroup(type, "cancel"));
  routes.post(path, handleEntry(type, "create"));
  routes.get(path, handleEntry(type, "list"));
  routes.get(path + "/:id", handleEntry(type, "details"));
  routes.put(path + "/:id", handleEntry(type, "update"));
  routes.patch(path + "/:id/cancel", handleEntry(type, "cancel"));
  routes.post(path + "/:id/settlements", handleEntry(type, "settle"));
  routes.get(path + "/:id/transactions", handleEntry(type, "history"));
  routes.post(path + "/:id/transactions/:transactionId/reverse", handleEntry(type, "reverse"));
}

export default routes;
