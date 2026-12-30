// Keep installed package notices alongside the assets served by Next.js.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const notices = [];
for (const [dir, entry] of Object.entries(lock.packages)) {
  if (!dir || entry.dev || !existsSync(dir)) continue;
  const name = dir.split("node_modules/").pop();
  const files = readdirSync(dir, { withFileTypes: true }).filter(
    file => file.isFile() && /^(license|licence|notice|copying)([.-].*)?$/i.test(file.name)
  );
  if (!files.length) continue;
  notices.push(name + " " + entry.version);
  for (const file of files) notices.push(readFileSync(dir + "/" + file.name, "utf8"));
}
writeFileSync("public/third-party-notices.txt", notices.join("\n\n"));
