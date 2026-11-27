import { Fragment, memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import AlphabetRail, { consumeAlphabetJump } from './AlphabetRail';
import PinIcon from '@/features/homePins/PinIcon';
import BannerSlot from '@/features/ads/BannerSlot';
import { getAlphabetSection } from '../domain/alphabetIndex';
import {
  BatteryCharging,
  Bell,
  BellOff,
  Bluetooth,
  Search,
  ShieldCheck,
  Vibrate,
  Volume2,
  VolumeX,
  Wifi,
} from "lucide-react";

const getAppDisplayName = (app) =>
  app?.displayName ||
  app?.name ||
  app?.label ||
  app?.title ||
  app?.packageName ||
  "";

function DrawerAppPopup({ app, onOpen, onDelete, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const canDelete = Boolean(onDelete) && app?.removable !== false;
  const remove = async () => {
    if (pending.current || !canDelete) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const result = await onDelete(app);
      if (result?.opened === false) throw new Error('not_opened');
      if (alive.current) onClose();
    }
    catch { if (alive.current) setError("Can't delete this app."); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  };
  const open = () => { if (!pending.current) { onOpen?.(app); onClose(); } };
  return <div className="drawer-popup-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="drawer-popup" data-testid="drawer-options" role="dialog" aria-modal="true" aria-labelledby="drawer-options-title">
      <h2 id="drawer-options-title">{getAppDisplayName(app)}</h2>
      <div className="drawer-popup__actions" aria-label="App actions">
        <button type="button" data-app-options-choice disabled={busy} onClick={open}>Open</button>
        {canDelete && <button type="button" data-app-options-choice data-app-options-delete disabled={busy} onClick={remove}>Delete</button>}
        <button type="button" data-app-options-choice data-app-options-cancel autoFocus onClick={onClose}>Cancel</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  </div>;
}

const Screen = ({
  currentView,
  menuItems,
  selectedIndex,
  selectedHomeTarget,
  homeNotice,
  homeDumbLock,
  muscleTip = null,
  currentTime,
  searchActive,
  searchQuery,
  onSearchFocus,
  onClockClick,
  onAppClick,
  onAppLongPress,
  onDeleteApp,
  onOpenMenu,
  onOpenSettings,
  onSettingClick,
  onContactClick,
  onListSearchFocus,
  onListJump,
  onBack,
  dialActive,
  dialNumber,
  adsEligible = false,
  isCalling = false,
  onCall,
  onDelete,
  deviceStatus,
  onNotificationStatusClick,
  onNotificationModeCycle,
  onSirenToggle,
  onStatusIconClick,
}) => {
  const menuScrollRef = useRef(null);
  // Entering a list commits its first rows with the key press; the remaining rows follow in a deferred render.
  const settledView = useDeferredValue(currentView);
  const listSettled = settledView === currentView;
  const [drawerApp, setDrawerApp] = useState(null);
  useLayoutEffect(() => { setDrawerApp(null); }, [currentView]);

  // Keep selection visible before paint. A rail jump owns its own alignment/glide.
  useLayoutEffect(() => {
    if (!['menu','settings','contacts','ai','maps','phone','cameras','messages-picker','pin-picker'].includes(currentView)) return;
    const container = menuScrollRef.current;
    if (!container || consumeAlphabetJump(container, menuItems, selectedIndex)) return;
    const row = container.querySelector('[data-selected-app-row="true"]');
    if (!row) return;
    const bounds = container.getBoundingClientRect();
    const selected = row.getBoundingClientRect();
    const top = bounds.top + container.clientTop;
    const bottom = top + container.clientHeight;
    let target = container.scrollTop;
    if (selected.top < top) target += selected.top - top;
    else if (selected.bottom > bottom) target += selected.bottom - bottom;
    else return;
    const max = Math.max(0, container.scrollHeight - container.clientHeight);
    target = Math.min(Math.max(0, target), max);
    if (Math.abs(target - container.scrollTop) < 1) return;
    if (typeof container.scrollTo === 'function') container.scrollTo({ top: target, behavior: 'auto' });
    else container.scrollTop = target;
  }, [currentView, selectedIndex, menuItems, listSettled]);

  const formattedTime = useMemo(() => {
    return currentTime.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }, [currentTime]);

  const formattedDate = useMemo(() => {
    const weekday = currentTime.toLocaleDateString("en-US", { weekday: "short" });
    const day = String(currentTime.getDate()).padStart(2, "0");
    const month = currentTime.toLocaleDateString("en-US", { month: "short" });
    return `${weekday}, ${day} ${month}`;
  }, [currentTime]);

  // Render Direct Dialing Screen
  if (dialActive) {
    return (
      <div className={`lcd-screen lcd-dial-screen ${adsEligible ? 'lcd-dial-screen--ad' : ''}`.trim()} data-testid="screen-dial">
        <LcdStatus status={deviceStatus} onNotificationsClick={onNotificationModeCycle} onNotificationsLongPress={onNotificationStatusClick} onSirenToggle={onSirenToggle} onStatusClick={onStatusIconClick} />
        {adsEligible ? <BannerSlot placement="dial"><div className="lcd-list-time">{formattedTime}</div></BannerSlot> : <div className="lcd-list-time">{formattedTime}</div>}
        <div className="lcd-dial-label">{isCalling ? "Calling..." : "Enter number"}</div>
        <div className="lcd-dial-number" aria-live="polite">{dialNumber}</div>
        <div className="lcd-dial-rule" aria-hidden="true" />
        <div className="lcd-dial-softkeys">
          <button
            type="button"
            onPointerDown={(e) => { e.preventDefault(); onCall?.(dialNumber); }}
            onClick={(e) => { e.preventDefault(); }}
          >
            Call
          </button>
          <button
            type="button"
            onPointerDown={(e) => { e.preventDefault(); onDelete?.(); }}
            onClick={(e) => { e.preventDefault(); }}
          >
            Clear
          </button>
        </div>
      </div>
    );
  }

  if (currentView === "home") {
    return (
      <div className="lcd-screen lcd-home" data-testid="screen-home">
        <LcdStatus status={deviceStatus} onNotificationsClick={onNotificationModeCycle} onNotificationsLongPress={onNotificationStatusClick} onSirenToggle={onSirenToggle} onStatusClick={onStatusIconClick} />

        {homeNotice || <div className="lcd-identity">
          <div className="lcd-carrier">
            {deviceStatus?.carrierName}
          </div>
          <div className="lcd-date" aria-label={formattedDate}>
            {formattedDate}
          </div>
        </div>}
        {!homeNotice && homeDumbLock}

        <button
          type="button"
          className={`lcd-time ${selectedHomeTarget === "clock" ? "is-selected" : ""}`}
          data-testid="home-time"
          aria-label={`Open Clock, current time ${formattedTime}`}
          onClick={onClockClick}
        >
          <span>{formattedTime}</span>
        </button>

        {muscleTip && (
          <div className="lcd-muscle-tip" data-testid="home-muscle-tip">
            {muscleTip}
          </div>
        )}

        <div className="lcd-shortcuts" data-testid="home-menu">
          {menuItems.map((item, index) => (
            <HomeShortcut
              key={item.id}
              item={item}
              isSelected={selectedHomeTarget === item.id}
              onClick={() => onAppClick(item.action ? item : (item.app || item))}
              onLongPress={() => onAppLongPress?.(item)}
            />
          ))}
        </div>

        <div className="lcd-softkeys" aria-label="Home screen actions">
          <button type="button" className={selectedHomeTarget === "search" ? "is-selected" : ""} onClick={onSearchFocus} aria-label="Open built-in browser">Go to</button>
          <button
            type="button"
            onClick={onOpenMenu}
          >
            Menu
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
          >
            Settings
          </button>
        </div>
      </div>
    );
  }

  if (currentView === "menu" || currentView === "settings" || currentView === "contacts" || currentView === "ai" || currentView === "maps" || currentView === "phone" || currentView === "cameras" || currentView === "messages-picker" || currentView === "pin-picker") {
    const isSettings = currentView === "settings";
    const isContacts = currentView === "contacts";
    const isAi = currentView === "ai";
    const isMaps = currentView === "maps";
    const isPhone = currentView === "phone";
    const isCameras = currentView === "cameras";
    const isMessagesPicker = currentView === "messages-picker";
    const isPinPicker = currentView === "pin-picker";
    const showBanner = adsEligible && (currentView === 'menu' || isSettings || isContacts);
    const screenTitle = isSettings ? "Settings" : isContacts ? "Contacts" : isMessagesPicker ? "Messages" : isAi ? "AI" : isMaps ? "Maps" : isPhone ? "Phone" : isCameras ? "Camera" : isPinPicker ? "Add to Home" : "Menu";

    return (
      <div className={`lcd-screen lcd-list-screen ${isContacts ? "lcd-list-screen--contacts" : ""} ${showBanner ? 'lcd-list-screen--ad' : ''}`.trim()} data-testid={isContacts ? "screen-contacts" : isSettings ? "screen-settings" : isMessagesPicker ? "screen-messages-picker" : isAi ? "screen-ai" : isMaps ? "screen-maps" : isPhone ? "screen-phone" : isCameras ? "screen-cameras" : isPinPicker ? "screen-pin-picker" : "screen-menu"}>
        <LcdStatus status={deviceStatus} onNotificationsClick={onNotificationModeCycle} onNotificationsLongPress={onNotificationStatusClick} onSirenToggle={onSirenToggle} onStatusClick={onStatusIconClick} />
        {showBanner ? <BannerSlot placement={currentView} suspended={Boolean(drawerApp)}><div className="lcd-list-time">{formattedTime}</div></BannerSlot> : <div className="lcd-list-time">{formattedTime}</div>}
        <div className="lcd-list-header">
          <div className="lcd-list-title">{screenTitle}</div>
          <button
            type="button"
            className={`lcd-list-search ${searchActive ? "is-active" : ""}`}
            onClick={onListSearchFocus}
            aria-label={`Search ${screenTitle.toLowerCase()}`}
          >
            <Search aria-hidden="true" />
            <span>{searchQuery || "Search"}</span>
            {searchActive && !searchQuery && <i aria-hidden="true" />}
          </button>
        </div>

        <div className="alphabet-list-region">
        <div
          ref={menuScrollRef}
          className={`lcd-list ${isContacts ? "lcd-list--contacts" : ""}`}
          data-search-active={!isSettings && searchActive ? "true" : undefined}
          data-search-query={!isSettings && searchQuery ? searchQuery : undefined}
        >
          {menuItems.length === 0 && (
            <div className="lcd-list-empty" data-testid="app-search-empty">
              {"No matches"}
            </div>
          )}

          {firstCommitRows(menuItems, selectedIndex, listSettled).map((item, index) => {
            const isSelected = selectedIndex === index;

            if (isContacts) {
              return (
                <div
                  key={item.id || `${item.name}-${item.number}-${index}`}
                  className={`lcd-contact-row ${isSelected ? "is-selected" : ""}`}
                  data-selected-app-row={isSelected ? "true" : undefined}
                  data-alphabet-row
                  role="button"
                  tabIndex={0}
                  onClick={() => onContactClick ? onContactClick(item) : onAppClick(item)}
                >
                  <div className="lcd-contact-name">{item.name}</div>
                  <div className="lcd-contact-number">{item.number}</div>
                </div>
              );
            }

            const section = item.alphabetSection === 'top' ? 'Top' : getAlphabetSection(getAppDisplayName(item));
            const previous = menuItems[index - 1];
            const previousSection = previous?.alphabetSection === 'top' ? 'Top' : getAlphabetSection(getAppDisplayName(previous));
            return (
              <Fragment key={item.id}>
              {currentView === 'menu' && (index === 0 || section !== previousSection) &&
                <div className="alphabet-section-heading" aria-hidden="true">{section}</div>}
              <ListRow
                item={item}
                isSettings={isSettings}
                isSelected={isSelected}
                testId={isSettings ? `settings-item-${item.id}` : `app-list-item-${item.id}`}
                onClick={() => isSettings ? onSettingClick(item) : onAppClick(item)}
                onLongPress={currentView === "menu" && item.packageName ? () => setDrawerApp(item) : undefined}
              />
              </Fragment>
            );
          })}
        </div>
        {(currentView === 'menu' || isSettings || isContacts) &&
          <AlphabetRail items={menuItems} getLabel={getAppDisplayName} scrollRef={menuScrollRef} onJump={onListJump} />}
        </div>

        {isContacts ? (
          <div className="lcd-list-softkeys lcd-list-softkeys--contacts">
            <button type="button" onClick={onDelete}>Delete</button>
            <button type="button" onClick={() => onContactClick ? onContactClick(menuItems[selectedIndex]) : onAppClick(menuItems[selectedIndex])}>Call</button>
            <button type="button" onClick={onBack}>Exit</button>
          </div>
        ) : isSettings ? (
          <div className="lcd-list-softkeys lcd-list-softkeys--settings">
            <button type="button" onClick={onDelete}>Delete</button>
            <button type="button" onClick={() => onSettingClick(menuItems[selectedIndex])}>Select</button>
            <button type="button" onClick={onBack}>Exit</button>
          </div>
        ) : (
          <div className="lcd-list-softkeys lcd-list-softkeys--menu">
            <button type="button" onClick={onDelete}>Delete</button>
            <button type="button" onClick={() => onAppClick(menuItems[selectedIndex])}>Select</button>
            <button type="button" onClick={onBack}>Exit</button>
          </div>
        )}

        {drawerApp && <DrawerAppPopup app={drawerApp} onOpen={onAppClick} onDelete={onDeleteApp} onClose={() => setDrawerApp(null)} />}
      </div>
    );
  }

  return null;
};

const LcdStatus = memo(({ status, onNotificationsClick, onNotificationsLongPress, onSirenToggle, onStatusClick }) => (
  <div className="lcd-status" aria-label="Live device status">
    <span className="lcd-status__left">
      <StatusButton label="Open network settings" onClick={() => onStatusClick("network")}>
        <span className="lcd-signal" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      </StatusButton>
      {status?.wifi && <StatusButton label="Open Wi-Fi settings" onClick={() => onStatusClick("wifi")}><Wifi /></StatusButton>}
      {status?.bluetooth && <StatusButton label="Open Bluetooth settings" onClick={() => onStatusClick("bluetooth")}><Bluetooth /></StatusButton>}
      {status?.vpn && <StatusButton label="Open VPN settings" onClick={() => onStatusClick("vpn")}><ShieldCheck /></StatusButton>}
      <StatusButton
        label={status?.sirenMuted ? "Alarm audio muted" : "Alarm audio active"}
        onClick={onSirenToggle}
      >
        {status?.sirenMuted
          ? <VolumeX aria-hidden="true" />
          : <Volume2 aria-hidden="true" />}
      </StatusButton>
    </span>
    <span className="lcd-status__right">
      <button
        type="button"
        className="lcd-notifications"
        onClick={onNotificationsClick}
        onContextMenu={(event) => { event.preventDefault(); onNotificationsLongPress(); }}
        aria-label={`Notifications ${status?.notificationMode || "active"}; tap to change mode`}
      >
        {status?.notificationMode === "muted"
          ? <BellOff aria-hidden="true" />
          : status?.notificationMode === "vibrate"
            ? <Vibrate aria-hidden="true" />
            : <Bell aria-hidden="true" />}
        {!!status?.notificationCount && <b>{Math.min(status.notificationCount, 99)}</b>}
      </button>
      {status?.powerSave && <StatusButton label="Open power-saving settings" onClick={() => onStatusClick("battery")}><span className="lcd-power-save">P</span></StatusButton>}
      {status?.charging && <StatusButton label="Open battery settings" onClick={() => onStatusClick("battery")}><BatteryCharging className="lcd-charging" /></StatusButton>}
      <StatusButton label={`Open battery settings, ${status?.batteryLevel ?? 100}% remaining`} onClick={() => onStatusClick("battery")}>
        <span className="lcd-battery" aria-hidden="true"><i style={{ width: `${Math.max(4, status?.batteryLevel ?? 100)}%` }} /></span>
      </StatusButton>
    </span>
  </div>
));

const StatusButton = ({ label, onClick, children }) => (
  <button type="button" className="lcd-status-button" aria-label={label} onClick={onClick}>
    {children}
  </button>
);

LcdStatus.displayName = "LcdStatus";

const HomeShortcut = memo(({ item, isSelected, onClick, onLongPress }) => {
  const timerRef = useRef(null);
  const longPressFiredRef = useRef(false);

  const startPress = useCallback(() => {
    if (!onLongPress) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    longPressFiredRef.current = false;
    timerRef.current = setTimeout(() => {
      longPressFiredRef.current = true;
      timerRef.current = null;
      onLongPress();
    }, 400);
  }, [onLongPress]);

  const endPress = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => endPress, [endPress]);

  const handleClick = useCallback((e) => {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      e?.preventDefault?.();
      return;
    }
    onClick?.();
  }, [onClick]);

  const handleContextMenu = useCallback((e) => {
    e.preventDefault();
    if (onLongPress) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      longPressFiredRef.current = true;
      onLongPress();
    }
  }, [onLongPress]);

  return (
    <button
      type="button"
      data-testid={`home-slot-${item.slot}`}
      data-shortcut-id={item.id}
      data-pin-state={item.state}
      className={`lcd-shortcut ${isSelected ? "is-selected" : ""} ${item.state === "empty" ? "is-empty" : ""}`}
      onClick={handleClick}
      onPointerDown={startPress}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onPointerLeave={endPress}
      onContextMenu={handleContextMenu}
      aria-label={item.state === "empty" ? "Empty slot, add an app" : `Open ${item.label}`}
    >
      <span className="lcd-shortcut__icon">
        <PinIcon icon={item.icon}
          semantic={item.state === "builtin" ? item.entry?.id : undefined}
          packageName={item.state === "app" ? item.app?.packageName : undefined} />
        {item.badgeCount > 0 && <b>{Math.min(item.badgeCount, 99)}</b>}
      </span>
    </button>
  );
});

HomeShortcut.displayName = "HomeShortcut";

// Mounting every row of a long list inside the key press made opening Menu cost about 80 ms on a mid-range phone
// (measured 2026-11-10). The first commit carries only the rows that can be on screen; a selection further down keeps the
// full list so it is never missing from the first frame.
export const LIST_FIRST_COMMIT_ROWS = 16;
export const firstCommitRows = (items, selectedIndex, settled) =>
  settled || items.length <= LIST_FIRST_COMMIT_ROWS || selectedIndex >= LIST_FIRST_COMMIT_ROWS
    ? items : items.slice(0, LIST_FIRST_COMMIT_ROWS);

const ListRow = memo(({ item, isSelected, isSettings, onClick, onLongPress, testId }) => {
  const itemName = getAppDisplayName(item) || "Unknown item";
  const timer = useRef(null); const held = useRef(false);
  const cancelHold = () => { clearTimeout(timer.current); timer.current = null; };
  useEffect(() => cancelHold, [onLongPress]);

  return (
    <button
      type="button"
      data-selected-app-row={isSelected ? "true" : undefined}
      data-alphabet-row
      data-testid={testId}
      onClick={event => { if (held.current) { held.current = false; event.preventDefault(); } else onClick?.(); }}
      onPointerDown={event => {
        if (!onLongPress || (event.button != null && event.button !== 0)) return;
        cancelHold(); held.current = false;
        timer.current = setTimeout(() => { timer.current = null; held.current = true; onLongPress(); }, 500);
      }}
      onPointerUp={cancelHold} onPointerLeave={cancelHold} onPointerCancel={cancelHold}
      onContextMenu={event => { if (onLongPress) { event.preventDefault(); cancelHold(); held.current = true; onLongPress(); } }}
      role={typeof item.switchOn === "boolean" ? "switch" : undefined}
      aria-checked={typeof item.switchOn === "boolean" ? item.switchOn : undefined}
      aria-label={typeof item.switchOn === "boolean" ? item.switchLabel : undefined}
      className={`lcd-list-row ${isSelected ? "is-selected" : ""} ${item.id === "customization" ? "is-customization" : ""} ${item.id === "dumb-mode" && item.switchOn ? "is-dumb-mode-active" : ""}`}
    >
      <span>{itemName}</span>
      {typeof item.switchOn === "boolean" && <span className={`lcd-setting-switch ${item.switchOn ? "is-on" : ""}`} aria-hidden="true"><span /></span>}
    </button>
  );
});

ListRow.displayName = "ListRow";

const areScreenPropsEqual = (previous, next) => {
  if (previous.homeDumbLock !== next.homeDumbLock || previous.homeNotice !== next.homeNotice) return false;
  if (previous.adsEligible !== next.adsEligible) return false;
  // Every LCD now exposes the current clock. Stable rows/callbacks must not
  // freeze it; seconds within the same displayed minute need no repaint.
  if (Math.floor(previous.currentTime?.getTime() / 60000) !== Math.floor(next.currentTime?.getTime() / 60000)) return false;
  // A callback closes over navigation/default-app state even if the visible
  // rows are unchanged. Keeping an older callback can send taps to stale state.
  if (Object.keys({ ...previous, ...next }).some((key) =>
    (typeof previous[key] === "function" || typeof next[key] === "function") &&
    previous[key] !== next[key]
  )) return false;
  if (previous.currentView !== next.currentView) {
    return false;
  }

  if (
    previous.dialActive !== next.dialActive ||
    previous.dialNumber !== next.dialNumber ||
    previous.isCalling !== next.isCalling
  ) {
    return false;
  }

  const prevDs = previous.deviceStatus;
  const nextDs = next.deviceStatus;
  if (prevDs !== nextDs) {
    if (
      !prevDs ||
      !nextDs ||
      prevDs.notificationCount !== nextDs.notificationCount ||
      prevDs.notificationMode !== nextDs.notificationMode ||
      prevDs.batteryLevel !== nextDs.batteryLevel ||
      prevDs.charging !== nextDs.charging ||
      prevDs.powerSave !== nextDs.powerSave ||
      prevDs.wifi !== nextDs.wifi ||
      prevDs.bluetooth !== nextDs.bluetooth ||
      prevDs.vpn !== nextDs.vpn ||
      prevDs.sirenMuted !== nextDs.sirenMuted ||
      prevDs.carrierName !== nextDs.carrierName
    ) {
      return false;
    }
  }

  if (next.currentView === "menu" || next.currentView === "settings" || next.currentView === "contacts" || next.currentView === "ai" || next.currentView === "maps" || next.currentView === "phone" || next.currentView === "cameras" || next.currentView === "messages-picker" || next.currentView === "pin-picker") {
    return (
      previous.menuItems === next.menuItems &&
      previous.selectedIndex === next.selectedIndex &&
      previous.searchActive === next.searchActive &&
      previous.searchQuery === next.searchQuery
    );
  }

  return (
    previous.menuItems === next.menuItems &&
    previous.selectedIndex === next.selectedIndex &&
    previous.selectedHomeTarget === next.selectedHomeTarget &&
    previous.currentTime === next.currentTime
  );
};

export default memo(Screen, areScreenPropsEqual);
