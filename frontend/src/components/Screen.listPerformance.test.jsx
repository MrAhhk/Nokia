import fs from "fs";
import path from "path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import Screen, { LIST_FIRST_COMMIT_ROWS, firstCommitRows } from "./Screen";

global.IS_REACT_ACT_ENVIRONMENT = true;

const items = Array.from({ length: 60 }, (_, i) => ({ id: `app-${i}`, label: `App ${String(i).padStart(2, "0")}`, packageName: `p.${i}` }));
const props = { currentTime: new Date(2026, 10, 10, 9, 41), deviceStatus: {}, onAppClick: () => {}, onSettingClick: () => {} };

describe("long lists stay cheap inside the key press", () => {
  test("the first commit carries one screenful; a settled list, a short list or a deep selection carries everything", () => {
    expect(firstCommitRows(items, 0, false)).toHaveLength(LIST_FIRST_COMMIT_ROWS);
    expect(firstCommitRows(items, 0, false)[0]).toBe(items[0]);
    expect(firstCommitRows(items, 0, true)).toBe(items);
    expect(firstCommitRows(items.slice(0, LIST_FIRST_COMMIT_ROWS), 0, false)).toHaveLength(LIST_FIRST_COMMIT_ROWS);
    expect(firstCommitRows(items, LIST_FIRST_COMMIT_ROWS, false)).toBe(items);
    expect(LIST_FIRST_COMMIT_ROWS).toBeLessThanOrEqual(24);
  });

  test("entering Menu commits a bounded number of rows first, then the complete list", async () => {
    const container = document.createElement("div"); document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Screen {...props} currentView="home" menuItems={[]} selectedIndex={0} />));
    // The navigation commit inserts the whole screen at once; rows mounted by the deferred render arrive as later additions.
    let lateRows = 0;
    const observer = new MutationObserver(records => records.forEach(record => {
      if (!record.target.classList?.contains("lcd-list")) return;
      record.addedNodes.forEach(node => { if (node.classList?.contains("lcd-list-row")) lateRows += 1; });
    }));
    observer.observe(container, { childList: true, subtree: true });
    await act(async () => root.render(<Screen {...props} currentView="menu" menuItems={items} selectedIndex={0} />));
    await act(async () => {});
    observer.disconnect();
    const rows = container.querySelectorAll(".lcd-list-row");
    expect(rows).toHaveLength(items.length);
    expect(rows[0].getAttribute("data-selected-app-row")).toBe("true");
    expect(lateRows).toBe(items.length - LIST_FIRST_COMMIT_ROWS);
    act(() => root.unmount()); container.remove();
  });

  test("off-screen rows and section headings skip layout and paint", () => {
    const css = fs.readFileSync(path.join(__dirname, "NokiaLauncher.css"), "utf8");
    expect(css).toMatch(/\.lcd-list > \.lcd-list-row \{[^}]*content-visibility: auto;[^}]*contain-intrinsic-block-size: auto 1px;/);
    expect(css).toMatch(/\.lcd-list > \.alphabet-section-heading \{[^}]*content-visibility: auto;[^}]*contain-intrinsic-block-size: auto 1\.2em;/);
  });
});
