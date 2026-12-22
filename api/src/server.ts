
import dotenv from "dotenv";
import app from "./app";
import prisma from "./config/database";

dotenv.config();

const PORT = process.env.PORT || 3333;

async function startServer() {
  try {
    await prisma.$connect();

    console.log("Banco de dados conectado com sucesso!");

    app.listen(PORT, () => {
      console.log(`Servidor rodando na porta ${PORT}`);
    });
  } catch (error) {
    console.error("Erro ao conectar com o banco:", error);
    process.exit(1);
  }
}

startServer();
