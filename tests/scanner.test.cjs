// Optional Node.js test. Only the DOM, camera, speech and HTTP responses are simulated.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const scripts = ["scanner.js", "app.js"].map(name =>
  fs.readFileSync(path.join(__dirname, "../static", name), "utf8"));
const fixture = fs.readFileSync(path.join(__dirname, "scanner.fixture.js"), "utf8");
vm.runInNewContext("(async()=>{" + fixture.replace("// APP", () => scripts.join("\n")) + "})()", {console})
  .catch(error => { console.error(error); process.exitCode = 1; });
