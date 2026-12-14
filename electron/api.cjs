const { join } = require("node:path");
const { pathToFileURL } = require("node:url");

process.once("disconnect", () => process.exit(0));
import(pathToFileURL(join(__dirname, "..", "apps", "api", "dist", "start.js")).href)
  .then(() => process.send("ready"))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
