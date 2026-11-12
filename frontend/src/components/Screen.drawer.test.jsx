import { act } from "react";
import { createRoot } from "react-dom/client";
import Screen from "./Screen";
global.IS_REACT_ACT_ENVIRONMENT = true;

describe("drawer app popup", () => {
  let container, root, app, props;
  // React derives onPointerLeave from the browser's pointerout event.
  const pointer = (row, type) => row.dispatchEvent(new MouseEvent(type === "pointerleave" ? "pointerout" : type, { bubbles: true, button: 0 }));
  const button = (label) => [...container.querySelectorAll("[data-app-options-choice]")].find((item) => item.textContent === label);
  const hold = () => { const row = container.querySelector('[data-testid="app-list-item-example"]'); act(() => pointer(row, "pointerdown")); act(() => jest.advanceTimersByTime(500)); act(() => { pointer(row, "pointerup"); row.click(); }); };
  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
    app = { id: "example", name: "Example", packageName: "org.example.app", removable: true };
    props = { currentView: "menu", menuItems: [app], selectedIndex: 0, deviceStatus: {}, currentTime: new Date(), onAppClick: jest.fn(), onDeleteApp: jest.fn().mockResolvedValue({}) };
    act(() => root.render(<Screen {...props} />));
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); jest.useRealTimers(); });

  test("a 500ms hold opens a small popup with Open, Delete, Cancel over the list; the held click does not launch", () => {
    hold();
    const popup = container.querySelector('[data-testid="drawer-options"]');
    expect(popup.getAttribute("role")).toBe("dialog");
    expect([...popup.querySelectorAll("[data-app-options-choice]")].map((b) => b.textContent)).toEqual(["Open", "Delete", "Cancel"]);
    expect(popup.querySelector(".miniscreen-clock")).toBeNull();
    expect(container.querySelector('[data-testid="app-list-item-example"]')).not.toBeNull();
    expect(document.activeElement).toBe(button("Cancel"));
    expect(props.onAppClick).not.toHaveBeenCalled();
  });
  test("a hold shorter than 500ms does not open the popup", () => {
    const row = container.querySelector('[data-testid="app-list-item-example"]');
    act(() => pointer(row, "pointerdown"));
    act(() => jest.advanceTimersByTime(499));
    expect(container.querySelector('[data-testid="drawer-options"]')).toBeNull();
  });
  test("the context menu opens the popup without launching", () => {
    act(() => container.querySelector('[data-testid="app-list-item-example"]')
      .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    expect(container.querySelector('[data-testid="drawer-options"]')).not.toBeNull();
    expect(props.onAppClick).not.toHaveBeenCalled();
  });
  test("Open launches and closes; Cancel closes", () => {
    hold(); act(() => button("Open").click());
    expect(props.onAppClick).toHaveBeenCalledWith(app);
    expect(container.querySelector('[data-testid="drawer-options"]')).toBeNull();
    hold(); act(() => button("Cancel").click());
    expect(container.querySelector('[data-testid="drawer-options"]')).toBeNull();
  });
  test("touching outside the popup closes it", () => {
    hold();
    act(() => container.querySelector(".drawer-popup-backdrop").click());
    expect(container.querySelector('[data-testid="drawer-options"]')).toBeNull();
    expect(props.onAppClick).not.toHaveBeenCalled();
  });
  test("Delete asks Android to uninstall that app and closes", async () => {
    hold(); await act(async () => button("Delete").click());
    expect(props.onDeleteApp).toHaveBeenCalledWith(app);
    expect(container.querySelector('[data-testid="drawer-options"]')).toBeNull();
  });
  test("a failed Delete keeps the popup with a short error", async () => {
    act(() => root.render(<Screen {...props} onDeleteApp={jest.fn().mockRejectedValue(Error("unavailable"))} />));
    hold(); await act(async () => button("Delete").click());
    expect(container.querySelector('[data-testid="drawer-options"] [role="alert"]').textContent).toBe("Can't delete this app.");
  });
  test("a Delete that resolves with opened:false counts as a failure", async () => {
    act(() => root.render(<Screen {...props} onDeleteApp={jest.fn().mockResolvedValue({ opened: false })} />));
    hold(); await act(async () => button("Delete").click());
    expect(container.querySelector('[data-testid="drawer-options"] [role="alert"]').textContent).toBe("Can't delete this app.");
  });
  test("no Delete for apps Android will not remove; unknown removability stays removable", () => {
    act(() => root.render(<Screen {...props} menuItems={[{ ...app, removable: false }]} />));
    hold();
    expect(button("Delete")).toBeUndefined();
    act(() => button("Cancel").click());
    act(() => root.render(<Screen {...props} menuItems={[{ ...app, removable: undefined }]} />));
    hold();
    expect(button("Delete")).toBeDefined();
  });
  test("repeated Delete taps start only one pending handoff", async () => {
    let finish;
    const remove = jest.fn(() => new Promise((resolve) => { finish = resolve; }));
    act(() => root.render(<Screen {...props} onDeleteApp={remove} />));
    hold();
    act(() => { button("Delete").click(); button("Delete").click(); });
    expect(remove).toHaveBeenCalledTimes(1);
    await act(async () => finish({}));
  });
  test.each(["pointerup", "pointerleave", "pointercancel"])("%s cancels an unfinished hold", (type) => {
    const row = container.querySelector('[data-testid="app-list-item-example"]');
    act(() => pointer(row, "pointerdown"));
    act(() => jest.advanceTimersByTime(250));
    act(() => pointer(row, type));
    act(() => jest.advanceTimersByTime(500));
    expect(container.querySelector('[data-testid="drawer-options"]')).toBeNull();
    expect(props.onAppClick).not.toHaveBeenCalled();
  });
  test("Delete uses the latest onDelete callback", async () => {
    const latestDelete = jest.fn().mockResolvedValue({ opened: true });
    act(() => root.render(<Screen {...props} onDeleteApp={latestDelete} />));
    hold(); await act(async () => button("Delete").click());
    expect(latestDelete).toHaveBeenCalledTimes(1);
    expect(latestDelete).toHaveBeenCalledWith(app);
    expect(props.onDeleteApp).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="drawer-options"]')).toBeNull();
  });
  test("leaving the drawer cancels its pending hold", () => {
    act(() => pointer(container.querySelector('[data-testid="app-list-item-example"]'), "pointerdown"));
    act(() => root.render(<Screen {...props} currentView="home" menuItems={[]} />));
    act(() => jest.advanceTimersByTime(500));
    act(() => root.render(<Screen {...props} />));
    expect(container.querySelector('[data-testid="drawer-options"]')).toBeNull();
  });
});

test("drawer taps use the latest callback even when rows and selection stay unchanged", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const app = { id: "example", name: "Example" };
  const props = { currentView: "menu", menuItems: [app], selectedIndex: 0, deviceStatus: {}, currentTime: new Date() };
  const oldClick = jest.fn();
  const newClick = jest.fn();
  try {
    act(() => root.render(<Screen {...props} onAppClick={oldClick} />));
    act(() => root.render(<Screen {...props} onAppClick={newClick} />));
    act(() => container.querySelector('[data-testid="app-list-item-example"]').click());
    expect(newClick).toHaveBeenCalledWith(app);
    expect(oldClick).not.toHaveBeenCalled();
  } finally { act(() => root.unmount()); }
});

test("leaving Home cancels an unfinished shortcut long press", () => {
  jest.useFakeTimers();
  const container = document.createElement("div");
  const root = createRoot(container);
  const onLongPress = jest.fn();
  const props = { currentTime: new Date(), deviceStatus: {}, selectedIndex: 0 };
  try {
    act(() => root.render(<Screen {...props} currentView="home"
      menuItems={[{ id: "slot-0", slot: 0, state: "builtin", entry: { kind: "builtin", id: "phone" }, label: "Phone" }]} onAppLongPress={onLongPress} />));
    act(() => container.querySelector('[data-testid="home-slot-0"]')
      .dispatchEvent(new Event("pointerdown", { bubbles: true })));
    act(() => root.render(<Screen {...props} currentView="menu" menuItems={[]} />));
    act(() => jest.advanceTimersByTime(500));
    expect(onLongPress).not.toHaveBeenCalled();
  } finally { act(() => root.unmount()); jest.useRealTimers(); }
});
