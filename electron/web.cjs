process.once("disconnect", () => process.exit(0));
import("vite")
  .then(async ({ createServer }) => {
    const server = await createServer();
    await server.listen();
    process.send("ready");
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
