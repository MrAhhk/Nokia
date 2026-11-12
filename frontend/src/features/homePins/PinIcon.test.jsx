import { act } from "react";
import { createRoot } from "react-dom/client";
import PinIcon from "./PinIcon";
global.IS_REACT_ACT_ENVIRONMENT = true;

test("filled icons use fill, stroke icons use stroke; nothing has colour or images; nothing has colour or images", async () => {
  const c = document.createElement("div"); const root = createRoot(c);
  await act(async () => root.render(<><PinIcon icon={{ type: "brand", slug: "brand-whatsapp" }} /><PinIcon icon={{ type: "generic", name: "phone" }} /><PinIcon icon={{ type: "generic", name: "robot" }} /><PinIcon icon={{ type: "generic", name: "NoSuchIcon" }} /></>));
  await act(async () => {});
  const svgs = c.querySelectorAll("svg");
  expect(svgs.length).toBe(4);
  // Owner choice: Tabler filled first (WhatsApp, phone), outline where no filled variant exists (robot).
  expect(svgs[0].getAttribute("fill")).toBe("currentColor");
  expect(svgs[0].getAttribute("stroke")).toBeNull();
  expect(svgs[1].getAttribute("fill")).toBe("currentColor");
  expect(svgs[2].getAttribute("fill")).toBe("none");
  expect(svgs[2].getAttribute("stroke")).toBe("currentColor");
  expect(svgs[2].getAttribute("stroke-width")).toBe("2");
  expect(svgs[2].querySelectorAll("path").length).toBeGreaterThan(0);
  expect(svgs[3].innerHTML).toBe(PinIconHtml("app-window"));
  expect(c.querySelector("img")).toBeNull();
  expect(c.innerHTML).not.toMatch(/#[0-9a-f]{3,6}|rgb\(/i);
  act(() => root.unmount());
});

function PinIconHtml(name) {
  const c = document.createElement("div"); const root = createRoot(c);
  act(() => root.render(<PinIcon icon={{ type: "generic", name }} />));
  const html = c.querySelector("svg").innerHTML; act(() => root.unmount()); return html;
}
