/**
 * package.json の packageManager が、.tool-versions の Node に同梱の npm と一致しているかを判定する
 * (CLI は scripts/check-package-manager.ts)。食い違いの文を返し、一致すれば空の配列を返す。
 */
export function packageManagerProblems({
  packageManager,
  toolVersions,
  nodeVersion,
  bundledNpm,
}: {
  packageManager: unknown;
  toolVersions: string;
  nodeVersion: string;
  bundledNpm: string;
}): string[] {
  const pm =
    typeof packageManager === "string"
      ? /^npm@(\d+\.\d+\.\d+)$/.exec(packageManager)
      : null;
  if (!pm) {
    return [
      `package.json の packageManager が npm@<x.y.z> の形ではない: ${JSON.stringify(packageManager)}`,
    ];
  }
  const tool = /^nodejs[ \t]+(\S+)[ \t]*$/m.exec(toolVersions);
  if (!tool) return [".tool-versions に nodejs の行が無い"];
  // 同梱の npm は、いま動いている Node のものしか読めない。版が違えば比べる前提が崩れる
  if (tool[1] !== nodeVersion) {
    return [
      `いま動いている Node (${nodeVersion}) が .tool-versions の nodejs ${tool[1]} と違う。.tool-versions の Node で走らせ直す`,
    ];
  }
  if (pm[1] !== bundledNpm) {
    return [
      `package.json の packageManager (npm@${pm[1]}) が、Node ${nodeVersion} の npm (${bundledNpm}) と違う。` +
        "packageManager を、nodejs.org の dist/index.json でこの Node の npm 欄にある版に合わせる",
    ];
  }
  return [];
}
