/**
 * package.json の packageManager が、.tool-versions の Node に同梱の npm と一致しているかを見る
 * (npm run check:package-manager)。
 *
 * Workers Builds の npm は packageManager でしか変わらない(docs/node-upgrade.md)。Node を上げて
 * packageManager を上げ忘れても、CI は .tool-versions の Node に同梱の npm で動くので緑のまま、
 * Workers Builds だけが別の npm で動く。
 *
 * npm の版は、PATH の npm(`npm -v`)ではなく、いま動いている Node のインストール先にある npm の
 * package.json から読む。PATH の先に別の npm が置かれていても、この Node の npm を読める。
 * ただし `npm i -g npm` でこの Node の npm 自体を上げていると、上げた版を読む(手元だけ赤になる。
 * CI の Node は手つかずなので、黙って通ることはない)。
 */
import fs from "node:fs";
import path from "node:path";
import { packageManagerProblems } from "./lib/package-manager";

const read = (file: string) => fs.readFileSync(file, "utf8");

const problems = packageManagerProblems({
  packageManager: JSON.parse(read("package.json")).packageManager,
  toolVersions: read(".tool-versions"),
  nodeVersion: process.versions.node,
  bundledNpm: JSON.parse(
    read(
      path.join(
        path.dirname(process.execPath),
        "..",
        "lib",
        "node_modules",
        "npm",
        "package.json"
      )
    )
  ).version,
});

if (problems.length > 0) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
console.log(`✓ packageManager は Node ${process.versions.node} の npm と一致`);
