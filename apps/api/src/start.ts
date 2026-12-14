import { createServer } from "node:net";

// Compose publica este mismo puerto en el host para reservar el acceso a SQLite.
const storageGuard = createServer((socket) => socket.destroy());
try {
  await new Promise<void>((resolve, reject) => {
    storageGuard.once("error", reject);
    storageGuard.listen({ host: process.env.API_HOST ?? "127.0.0.1", port: 3001, exclusive: true }, resolve);
  });
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
    throw new Error("No se puede abrir SQLite: detén la otra instancia de Repo Board (puerto 3001 ocupado).", { cause: error });
  }
  throw error;
}
storageGuard.unref();
await import("./index.js");
