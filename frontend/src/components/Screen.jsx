import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import MiniscreenClock from './MiniscreenClock';
import AlphabetRail, { consumeAlphabetJump } from './AlphabetRail';
import { getAlphabetSection } from '../domain/alphabetIndex';
import {
  BatteryCharging,
  Bell,
  BellOff,
  Bluetooth,
  Camera,
  MapPin,
  MessageSquare,
  Phone,
  Search,
  ShieldCheck,
  Vibrate,
  Volume2,
  VolumeX,
  Wifi,
} from "lucide-react";

const ChatGptIcon = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
  </svg>
);

const HOME_ICONS = {
  phone: Phone,
  messages: MessageSquare,
  ai: ChatGptIcon,
  maps: MapPin,
  camera: Camera,
};

const getAppDisplayName = (app) =>
  app?.displayName ||
  app?.name ||
  app?.label ||
  app?.title ||
  app?.packageName ||
  "";

function DrawerAppOptions({ app, currentTime, onOpen, onDelete, onClose }) {
  const [selected, setSelected] = useState('cancel');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const remove = async () => {
    if (pending.current || !onDelete) return;
    pending.current = true;
    setBusy(true); setError('');
    try {
      const result = await onDelete(app);
      if (result?.opened === false) throw Error('unavailable');
      if (alive.current) onClose();
    } catch {
      if (alive.current) setError('Cannot open app settings. Try again.');
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const open = () => { if (!pending.current) { onOpen?.(app); onClose(); } };
  const select = () => {
    if (selected === 'open') open();
    else if (selected === 'delete') void remove();
    else onClose();
  };
  return <section className="lcd-screen drawer-app-options" data-testid="drawer-options" role="dialog" aria-modal="true" aria-labelledby="drawer-options-title">
    <MiniscreenClock currentTime={currentTime} />
    <header className="lcd-list-header"><h2 id="drawer-options-title">{getAppDisplayName(app)}</h2><span>Options</span></header>
    <div className="drawer-options-body">
      <div className="drawer-options-list" aria-label="App actions">
        <button type="button" data-app-options-choice data-selected={selected === 'open'} onFocus={() => setSelected('open')} disabled={busy} onClick={open}>Open app</button>
        <button type="button" data-app-options-choice data-selected={selected === 'delete'} onFocus={() => setSelected('delete')} disabled={busy || !onDelete} onClick={remove}>Delete app</button>
        <button type="button" data-app-options-choice data-selected={selected === 'cancel'} autoFocus data-app-options-cancel onFocus={() => setSelected('cancel')} onClick={onClose}>Cancel</button>
      </div>
      <p className="drawer-options-note">Delete opens Android app settings. You confirm Uninstall there.</p>
      {busy && <p role="status">Opening app settings…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer className="lcd-list-softkeys"><button type="button" data-app-options-delete disabled={busy || !onDelete} onClick={remove}>Delete</button><button type="button" disabled={busy} onClick={select}>Select</button><button type="button" onClick={onClose}>Back</button></footer>
  </section>;
}

const Screen = ({
  currentView,
  menuItems,
  selectedIndex,
  selectedHomeTarget,
  homeNotice,
  homeDumbLock,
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
  const [drawerApp, setDrawerApp] = useState(null);
  useLayoutEffect(() => { setDrawerApp(null); }, [currentView]);

  // Keep selection visible before paint. A rail jump owns its own alignment/glide.
  useLayoutEffect(() => {
    if (!['menu','settings','contacts','ai','maps','phone','cameras','messages-picker'].includes(currentView)) return;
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
  }, [currentView, selectedIndex, menuItems]);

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
      <div className="lcd-screen lcd-dial-screen" data-testid="screen-dial">
        <LcdStatus status={deviceStatus} onNotificationsClick={onNotificationModeCycle} onNotificationsLongPress={onNotificationStatusClick} onSirenToggle={onSirenToggle} onStatusClick={onStatusIconClick} />
        <MiniscreenClock currentTime={currentTime} />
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

  if (currentView === "menu" || currentView === "settings" || currentView === "contacts" || currentView === "ai" || currentView === "maps" || currentView === "phone" || currentView === "cameras" || currentView === "messages-picker") {
    const isSettings = currentView === "settings";
    const isContacts = currentView === "contacts";
    const isAi = currentView === "ai";
    const isMaps = currentView === "maps";
    const isPhone = currentView === "phone";
    const isCameras = currentView === "cameras";
    const isMessagesPicker = currentView === "messages-picker";
    const screenTitle = isSettings ? "Settings" : isContacts ? "Contacts" : isMessagesPicker ? "Messages" : isAi ? "AI" : isMaps ? "Maps" : isPhone ? "Phone" : isCameras ? "Camera" : "Menu";

    return (
      <div className={`lcd-screen lcd-list-screen ${isContacts ? "lcd-list-screen--contacts" : ""}`} data-testid={isContacts ? "screen-contacts" : isSettings ? "screen-settings" : isMessagesPicker ? "screen-messages-picker" : isAi ? "screen-ai" : isMaps ? "screen-maps" : isPhone ? "screen-phone" : isCameras ? "screen-cameras" : "screen-menu"}>
        <LcdStatus status={deviceStatus} onNotificationsClick={onNotificationModeCycle} onNotificationsLongPress={onNotificationStatusClick} onSirenToggle={onSirenToggle} onStatusClick={onStatusIconClick} />
        <div className="lcd-list-time">{formattedTime}</div>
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

          {menuItems.map((item, index) => {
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

        {drawerApp && <DrawerAppOptions app={drawerApp} currentTime={currentTime} onOpen={onAppClick} onDelete={onDeleteApp} onClose={() => setDrawerApp(null)} />}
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
  const Icon = HOME_ICONS[item.id] || Phone;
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

  const badgeCount = item.id === "camera" ? 0 : (item.badgeCount || 0);

  return (
    <button
      type="button"
      data-testid={`home-menu-item-${item.id}`}
      data-shortcut-id={item.id}
      className={`lcd-shortcut ${isSelected ? "is-selected" : ""}`}
      onClick={handleClick}
      onPointerDown={startPress}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onPointerLeave={endPress}
      onContextMenu={handleContextMenu}
      aria-label={`Open ${item.label}`}
    >
      <span className="lcd-shortcut__icon">
        <Icon aria-hidden="true" />
        {badgeCount > 0 && <b>{Math.min(badgeCount, 99)}</b>}
      </span>
    </button>
  );
});

HomeShortcut.displayName = "HomeShortcut";

const ListRow = memo(({ item, isSelected, onClick, onLongPress, testId }) => {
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

  if (next.currentView === "menu" || next.currentView === "settings" || next.currentView === "contacts" || next.currentView === "ai" || next.currentView === "maps" || next.currentView === "phone" || next.currentView === "cameras" || next.currentView === "messages-picker") {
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
