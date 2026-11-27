import { act } from "react";
import { createRoot } from "react-dom/client";
import Screen from "@/components/Screen";
import { IconThemeContext, ThemeIcon } from "./ThemeIcon";

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => act(() => root.unmount()));

function render(iconSet, colorMode, content) {
  act(() => root.render(
    <IconThemeContext.Provider value={{ iconSet, colorMode }}>
      {content}
    </IconThemeContext.Provider>
  ));
}

test("default, unknown sets and non-exact packages keep the supplied fallback", () => {
  const fallback = <i>Original</i>;
  render("default", "auto", <ThemeIcon packageName="com.whatsapp" fallback={fallback} />);
  expect(container.innerHTML).toBe("<i>Original</i>");
  render("s40", "auto", <ThemeIcon packageName="com.whatsapp.copy" fallback={fallback} />);
  expect(container.innerHTML).toBe("<i>Original</i>");
  render("unknown", "auto", <ThemeIcon semantic="phone">{fallback}</ThemeIcon>);
  expect(container.innerHTML).toBe("<i>Original</i>");
});

test.each(["classic", "s40", "s60"])("%s resolves exact modern packages and launcher actions", iconSet => {
  render(iconSet, "auto", <>
    <ThemeIcon packageName="com.whatsapp" />
    <ThemeIcon packageName="com.instagram.android" />
    <ThemeIcon semantic="phone" />
  </>);
  const icons = [...container.querySelectorAll("svg")];
  expect(icons.map(icon => icon.dataset.themeIcon)).toEqual(["whatsapp", "instagram", "phone"]);
  expect(icons.every(icon => icon.dataset.iconSet === iconSet)).toBe(true);
  expect(container.innerHTML).toContain("currentColor");
  expect(container.innerHTML).not.toMatch(/#[\da-f]{3,8}\b/i);
});

test("original colors render an opaque backing for S40 and S60 artwork", () => {
  const icon = <ThemeIcon packageName="org.telegram.messenger" />;
  render("s40", "original", icon);
  const s40 = container.innerHTML;
  expect(container.querySelector("svg > rect").getAttribute("fill")).toMatch(/^#/);
  render("s60", "original", icon);
  expect(container.innerHTML.replaceAll("s60", "s40")).not.toBe(s40);
});

test("App Drawer and Settings list rows NEVER render theme icons (Icon Style is Home-only)", () => {
  const app = { id: "wa", name: "WhatsApp", packageName: "com.whatsapp" };
  const setting = { id: "settings-phone-app", name: "Phone app" };
  const onAppClick = jest.fn();

  render("s40", "auto", <Screen currentView="menu" menuItems={[app]} selectedIndex={0}
    deviceStatus={{}} currentTime={new Date()} onAppClick={onAppClick} />);
  const row = container.querySelector('[data-testid="app-list-item-wa"]');
  expect(row.querySelector("svg")).toBeNull();
  act(() => row.click());
  expect(onAppClick).toHaveBeenCalledWith(app);

  render("s60", "original", <Screen currentView="settings" menuItems={[setting]} selectedIndex={0}
    deviceStatus={{}} currentTime={new Date()} />);
  expect(container.querySelector(".lcd-list-row svg")).toBeNull();
});

test("Home pins resolve built-ins and installed apps without reinterpreting empty slots or generic fallback icons", async () => {
  const items = [
    { id: "slot-0", slot: 0, state: "builtin", entry: { id: "phone" } },
    { id: "slot-1", slot: 1, state: "app", app: { packageName: "com.whatsapp" } },
    { id: "slot-2", slot: 2, state: "empty", entry: { id: "phone" }, icon: { type: "generic", name: "plus" } },
    { id: "slot-3", slot: 3, state: "app", app: { packageName: "org.example.unknown" },
      icon: { type: "generic", name: "phone" } },
  ];
  const screen = <Screen currentView="home" menuItems={items} selectedIndex={0}
    deviceStatus={{}} currentTime={new Date()} />;
  await act(async () => render("s40", "auto", screen));
  expect([...container.querySelectorAll(".lcd-shortcut svg")].map(icon => icon.dataset.themeIcon))
    .toEqual(["phone", "whatsapp", undefined, undefined]);
});
