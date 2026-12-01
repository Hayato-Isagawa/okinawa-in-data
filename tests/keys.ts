import { test } from "@playwright/test";

// macOS の WebKit は、Safari の既定と同じく、Tab ではリンクやボタンに止まらない(フォーム部品にだけ
// 止まる)。Option+Tab(Playwright では Alt+Tab)で止まる。そのまま Tab を押すテストは、フォーカスが
// どこにも移らないので、落ちるか、何も確かめないまま通る。Linux の WebKit と Chromium は Tab で止まる。
export const tabKey = (shift = false) => {
  const optionTab =
    test.info().project.use.browserName === "webkit" &&
    process.platform === "darwin";
  return `${optionTab ? "Alt+" : ""}${shift ? "Shift+" : ""}Tab`;
};
