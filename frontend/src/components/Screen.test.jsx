import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import Screen from "./Screen";

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderHome = (deviceStatus, selectedHomeTarget = "search") => renderToStaticMarkup(
  <Screen
    currentView="home"
    menuItems={[]}
    selectedIndex={0}
    selectedHomeTarget={selectedHomeTarget}
    currentTime={new Date("2026-08-21T12:00:00")}
    searchActive={false}
    searchQuery=""
    dialActive={false}
    dialNumber=""
    deviceStatus={deviceStatus}
  />
);

describe("home status icons", () => {
  test("uses volume icons for active and muted alarm audio", () => {
    expect(renderHome({ sirenMuted: false })).toContain("lucide-volume-2");
    expect(renderHome({ sirenMuted: true })).toContain("lucide-volume-x");
  });

  test("renders the selected home clock as a button without an inverse fill", () => {
    const markup = renderHome({}, "clock");
    expect(markup).toContain('class="lcd-time is-selected"');
    expect(markup).toContain('data-testid="home-time"');
    expect(markup).not.toContain('class="lcd-time is-selected" style="background');
  });

  test("keeps the browser reachable through Go to without the removed search bar", () => {
    expect(renderHome({})).toContain('aria-label="Open built-in browser"');
    expect(renderHome({})).toContain('Go to');
    expect(renderHome({})).not.toContain('class="lcd-search');
  });

  test("renders the live carrier and leaves its space empty without carrier data", () => {
    expect(renderHome({ carrierName: "MobiFone" })).toContain('class="lcd-carrier">MobiFone</div>');
    expect(renderHome({})).toContain('class="lcd-carrier"></div>');
    expect(renderHome({})).toContain('aria-label="Fri, 21 Aug"');
  });
});
describe("contacts screen", () => {
  const sampleContacts = [
    { id: "1", name: "An Na", number: "0915231765" },
    { id: "2", name: "Anh Bình", number: "0796359718" },
  ];

  const renderContacts = (query = "", selectedIndex = 0) => renderToStaticMarkup(
    <Screen
      currentView="contacts"
      menuItems={sampleContacts}
      selectedIndex={selectedIndex}
      currentTime={new Date("2026-08-21T12:00:00")}
      searchActive={Boolean(query)}
      searchQuery={query}
      dialActive={false}
      dialNumber=""
      deviceStatus={{}}
    />
  );

  test("renders contacts inside the standard lcd-screen miniscreen shell", () => {
    const markup = renderContacts();
    expect(markup).toContain('data-testid="screen-contacts"');
    expect(markup).toContain('class="lcd-screen lcd-list-screen lcd-list-screen--contacts"');
    expect(markup).toContain('class="lcd-list-title">Contacts</div>');
    expect(markup).toContain('class="lcd-list-search "');
    expect(markup).toContain('An Na');
    expect(markup).toContain('0915231765');
    expect(markup).toContain('Delete');
    expect(markup).toContain('Call');
    expect(markup).toContain('Exit');
  });

  test("displays search query and active state matching app drawer and settings", () => {
    const markup = renderContacts("an", 0);
    expect(markup).toContain('class="lcd-list-search is-active"');
    expect(markup).toContain('<span>an</span>');
  });
});

test.each(['menu', 'contacts', 'settings', 'dial'])('free %s reserves one banner slot and paid keeps the clock', currentView => {
  const props = { currentView, menuItems: [], selectedIndex: 0, currentTime: new Date('2026-08-21T12:00:00'),
    searchActive: false, searchQuery: '', dialActive: currentView === 'dial', dialNumber: '', deviceStatus: {} };
  const free = renderToStaticMarkup(<Screen {...props} adsEligible />);
  const paid = renderToStaticMarkup(<Screen {...props} adsEligible={false} />);
  expect(free).toContain(`data-testid="banner-slot-${currentView}"`);
  expect((free.match(/class="lcd-banner-slot"/g) || [])).toHaveLength(1);
  expect(paid).not.toContain('class="lcd-banner-slot"');
});

test('dial uses the list clock and preserves the entered number outside the ad slot', () => {
  const number = '1234567890'.repeat(30);
  const markup = renderToStaticMarkup(<Screen currentView="home" dialActive dialNumber={number}
    currentTime={new Date('2026-08-21T12:00:00')} deviceStatus={{}} adsEligible />);
  expect(markup).toContain('class="lcd-banner-slot"');
  expect(markup).toContain('class="lcd-list-time">12:00</div>');
  expect(markup).toContain(`class="lcd-dial-number" aria-live="polite">${number}</div>`);
  expect(markup.indexOf('class="lcd-dial-label"')).toBeGreaterThan(markup.indexOf('class="lcd-banner-slot"'));
  expect(markup.indexOf('class="lcd-dial-number"')).toBeGreaterThan(markup.indexOf('class="lcd-dial-label"'));
});

describe("homescreen shortcuts long press", () => {
  test("triggers onAppLongPress on contextmenu or long press", () => {
    jest.useFakeTimers();
    const onAppLongPress = jest.fn();
    const onAppClick = jest.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const shortcuts = [
      { id: "slot-0", slot: 0, state: "builtin", label: "Messages" },
      { id: "slot-1", slot: 1, state: "app", label: "Maps" },
    ];

    act(() => {
      root.render(
        <Screen
          currentView="home"
          menuItems={shortcuts}
          selectedIndex={0}
          selectedHomeTarget="slot-0"
          currentTime={new Date("2026-08-21T12:00:00")}
          onAppClick={onAppClick}
          onAppLongPress={onAppLongPress}
          deviceStatus={{}}
        />
      );
    });

    const msgBtn = container.querySelector('[data-testid="home-slot-0"]');
    expect(msgBtn).not.toBeNull();

    // Trigger contextmenu
    act(() => {
      msgBtn.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    expect(onAppLongPress).toHaveBeenCalledWith(shortcuts[0]);

    // Test pointer long-press
    act(() => {
      msgBtn.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    });
    act(() => {
      jest.advanceTimersByTime(450);
    });
    expect(onAppLongPress).toHaveBeenCalledTimes(2);

    // After long press, click should be suppressed
    act(() => {
      msgBtn.click();
    });
    expect(onAppClick).not.toHaveBeenCalled();

    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

});

describe("home shortcut notification badges", () => {
  test("renders circular notification badge on home shortcuts with positive badgeCount", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const shortcuts = [
      { id: "slot-0", slot: 0, state: "builtin", label: "Phone", badgeCount: 3 },
      { id: "slot-1", slot: 1, state: "builtin", label: "Messages", badgeCount: 5 },
      { id: "slot-2", slot: 2, state: "app", label: "ChatGPT", badgeCount: 1 },
      { id: "slot-3", slot: 3, state: "app", label: "Maps", badgeCount: 12 },
      { id: "slot-4", slot: 4, state: "builtin", label: "Camera", badgeCount: 0 }, // The launcher gives Camera no badge
    ];

    act(() => {
      root.render(
        <Screen
          currentView="home"
          menuItems={shortcuts}
          selectedIndex={0}
          selectedHomeTarget="slot-0"
          currentTime={new Date("2026-09-09T12:00:00")}
        />
      );
    });

    const phoneItem = container.querySelector('[data-shortcut-id="slot-0"]');
    expect(phoneItem.querySelector("b")?.textContent).toBe("3");

    const messagesItem = container.querySelector('[data-shortcut-id="slot-1"]');
    expect(messagesItem.querySelector("b")?.textContent).toBe("5");

    const aiItem = container.querySelector('[data-shortcut-id="slot-2"]');
    expect(aiItem.querySelector("b")?.textContent).toBe("1");

    const mapsItem = container.querySelector('[data-shortcut-id="slot-3"]');
    expect(mapsItem.querySelector("b")?.textContent).toBe("12");

    // Camera is strictly excluded from badge display
    const cameraItem = container.querySelector('[data-shortcut-id="slot-4"]');
    expect(cameraItem.querySelector("b")).toBeNull();

    act(() => root.unmount());
    container.remove();
  });

  test("caps badgeCount at 99 and does not render when badgeCount is 0", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const shortcuts = [
      { id: "slot-0", slot: 0, state: "builtin", label: "Phone", badgeCount: 150 },
      { id: "slot-1", slot: 1, state: "builtin", label: "Messages", badgeCount: 0 },
    ];

    act(() => {
      root.render(
        <Screen
          currentView="home"
          menuItems={shortcuts}
          selectedIndex={0}
          selectedHomeTarget="slot-0"
          currentTime={new Date("2026-09-09T12:00:00")}
        />
      );
    });

    const phoneItem = container.querySelector('[data-shortcut-id="slot-0"]');
    expect(phoneItem.querySelector("b")?.textContent).toBe("99");

    const messagesItem = container.querySelector('[data-shortcut-id="slot-1"]');
    expect(messagesItem.querySelector("b")).toBeNull();

    act(() => root.unmount());
    container.remove();
  });
});
