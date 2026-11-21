import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import MiniscreenClock from "@/components/MiniscreenClock";
import AlphabetRail from "@/components/AlphabetRail";
import { sortAlphabetically } from "@/domain/alphabetIndex";
import { NOKIA_MULTI_TAP_CYCLES } from "@/domain/keyGrammar";
import { createMultiTapComposer } from "@/domain/multiTapComposer";
import { SPEED_DIAL_KEYS, assignableContacts, searchContacts } from "./speedDialState";
import "./speedDial.css";

const STORAGE_WARNING = "Saved for now. Storage is unavailable.";
const contactLabel = (contact) => contact?.name || "";

/**
 * Settings > Speed dial, and the Home prompt shown when an empty key is held.
 * Modes: list (keys 2–9) · actions (Change / Remove) · picker (contacts) · prompt (Home).
 * The host owns the assignments; this view only asks it to assign or remove.
 */
const SpeedDialFeature = forwardRef(({
  assignments = {}, promptKey = null, currentTime, loadContacts, onAssign, onRemove, onExit,
}, ref) => {
  const [mode, setMode] = useState(promptKey ? "prompt" : "list");
  const [listIndex, setListIndex] = useState(() => Math.max(0, SPEED_DIAL_KEYS.indexOf(promptKey)));
  const [actionIndex, setActionIndex] = useState(0);
  const [pickIndex, setPickIndex] = useState(0);
  const [contacts, setContacts] = useState(null);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState("");
  const selectedRowRef = useRef(null);
  const pickerListRef = useRef(null);
  const composerRef = useRef(null);
  const activeKey = SPEED_DIAL_KEYS[listIndex];
  const fromHome = Boolean(promptKey);

  useEffect(() => {
    if (mode !== "picker" || contacts !== null) return undefined;
    let live = true;
    Promise.resolve(loadContacts?.())
      .then((list) => { if (live) setContacts(sortAlphabetically(assignableContacts(list), contactLabel)); })
      .catch(() => { if (live) setContacts([]); });
    return () => { live = false; };
  }, [mode, contacts, loadContacts]);

  useEffect(() => {
    selectedRowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [mode, listIndex, pickIndex, actionIndex]);

  // Keypad search, typed Nokia-style (multi-tap) like the Contacts screen.
  useEffect(() => {
    const composer = createMultiTapComposer({
      cycles: NOKIA_MULTI_TAP_CYCLES, delay: 600,
      onPreview: setPreview,
      onCommit: (char) => setQuery((value) => (value + char).slice(0, 40)),
    });
    composerRef.current = composer;
    return () => composer.dispose();
  }, []);
  const typed = query + preview;
  const visibleContacts = useMemo(() => searchContacts(contacts, typed), [contacts, typed]);
  useEffect(() => { setPickIndex(0); }, [typed]);
  const clearSearch = useCallback(() => {
    composerRef.current?.cancelPending();
    setQuery(""); setPreview("");
  }, []);
  const openPicker = useCallback(() => { clearSearch(); setPickIndex(0); setMode("picker"); }, [clearSearch]);

  const leavePicker = useCallback(() => {
    clearSearch();
    if (fromHome) { onExit(); return; }
    setMode("list");
  }, [fromHome, onExit, clearSearch]);

  const openKey = useCallback((index) => {
    setListIndex(index);
    setMessage("");
    if (assignments[SPEED_DIAL_KEYS[index]]) { setActionIndex(0); setMode("actions"); }
    else openPicker();
  }, [assignments, openPicker]);

  const removeKey = useCallback((key) => {
    if (!assignments[key]) return;
    setMessage(onRemove(key) ? `Key ${key} cleared.` : STORAGE_WARNING);
    setMode("list");
  }, [assignments, onRemove]);

  const pickContact = useCallback((contact) => {
    if (!contact) return;
    clearSearch();
    const saved = onAssign(activeKey, contact);
    if (fromHome) { onExit(); return; }
    setMessage(saved ? `${contact.name} is on key ${activeKey}.` : STORAGE_WARNING);
    setMode("list");
  }, [activeKey, fromHome, onAssign, onExit, clearSearch]);

  const chooseAction = useCallback((index) => {
    if (index === 0) openPicker();
    else removeKey(activeKey);
  }, [activeKey, removeKey, openPicker]);

  const handleKey = useCallback((key) => {
    const isSelect = ["SELECT", "SEND", "GREEN"].includes(key);
    const isBack = ["BACK", "SOFT_RIGHT", "END"].includes(key);
    if (mode === "prompt") {
      if (isSelect) { openPicker(); return true; }
      if (isBack || key === "DELETE") { onExit(); return true; }
      return true;
    }
    if (mode === "list") {
      if (key === "UP") { setListIndex((i) => (i + SPEED_DIAL_KEYS.length - 1) % SPEED_DIAL_KEYS.length); return true; }
      if (key === "DOWN") { setListIndex((i) => (i + 1) % SPEED_DIAL_KEYS.length); return true; }
      if (SPEED_DIAL_KEYS.includes(key)) { openKey(SPEED_DIAL_KEYS.indexOf(key)); return true; }
      if (isSelect) { openKey(listIndex); return true; }
      if (key === "DELETE") { removeKey(activeKey); return true; }
      if (isBack) { onExit(); return true; }
      return true;
    }
    if (mode === "actions") {
      if (key === "UP" || key === "DOWN") { setActionIndex((i) => 1 - i); return true; }
      if (isSelect) { chooseAction(actionIndex); return true; }
      if (key === "DELETE") { removeKey(activeKey); return true; }
      if (isBack) { setMode("list"); return true; }
      return true;
    }
    // picker: digits type a search; Delete erases the search before it leaves.
    const count = visibleContacts.length;
    if (NOKIA_MULTI_TAP_CYCLES[key]) { composerRef.current?.press(key); return true; }
    if (key === "0") { composerRef.current?.commit(); setQuery((value) => (value ? `${value} ` : value)); return true; }
    if (key === "UP" && count) { composerRef.current?.commit(); setPickIndex((i) => (i + count - 1) % count); return true; }
    if (key === "DOWN" && count) { composerRef.current?.commit(); setPickIndex((i) => (i + 1) % count); return true; }
    if (isSelect) { pickContact(visibleContacts[pickIndex]); return true; }
    if (key === "DELETE" && typed) {
      if (!composerRef.current?.cancelPending()) setQuery((value) => value.slice(0, -1));
      return true;
    }
    if (isBack || key === "DELETE") { leavePicker(); return true; }
    return true;
  }, [mode, listIndex, actionIndex, pickIndex, visibleContacts, typed, activeKey, openKey, removeKey, chooseAction, pickContact, leavePicker, onExit, openPicker]);

  useImperativeHandle(ref, () => ({ handleKey }), [handleKey]);

  const rowRef = (selected) => (selected ? selectedRowRef : undefined);
  let title = "Speed dial";
  let body;
  let softkeys;

  if (mode === "prompt") {
    body = <div className="speed-dial-prompt" role="alertdialog" aria-label={`Key ${promptKey} is empty`}>
      <p className="speed-dial-prompt__key">{promptKey}</p>
      <p>No contact on key {promptKey}.</p>
      <p>Assign one now?</p>
    </div>;
    softkeys = <><span /><button type="button" onClick={() => handleKey("SELECT")}>Assign</button><button type="button" onClick={onExit}>Back</button></>;
  } else if (mode === "list") {
    body = <ol className="speed-dial-list" aria-label="Speed dial keys">
      {SPEED_DIAL_KEYS.map((key, index) => {
        const contact = assignments[key];
        const selected = index === listIndex;
        return <li key={key}>
          <button type="button" ref={rowRef(selected)} data-testid={`speed-dial-row-${key}`}
            className={`lcd-list-row speed-dial-row ${selected ? "is-selected" : ""}`}
            onClick={() => openKey(index)}>
            <span className="speed-dial-row__key">{key}</span>
            <span className="speed-dial-row__name">{contact ? contact.name : "(empty)"}</span>
          </button>
        </li>;
      })}
      <li className="speed-dial-note">Hold 1 on Home for voicemail.</li>
    </ol>;
    softkeys = <><button type="button" onClick={() => removeKey(activeKey)}>Delete</button><button type="button" onClick={() => openKey(listIndex)}>Select</button><button type="button" onClick={onExit}>Back</button></>;
  } else if (mode === "actions") {
    const contact = assignments[activeKey];
    title = `Key ${activeKey}`;
    body = <div className="speed-dial-actions">
      <p className="speed-dial-current">{contact?.name}<br /><small>{contact?.number}</small></p>
      {["Change", "Remove"].map((label, index) => <button type="button" key={label} ref={rowRef(index === actionIndex)}
        className={`lcd-list-row ${index === actionIndex ? "is-selected" : ""}`} onClick={() => chooseAction(index)}>{label}</button>)}
    </div>;
    softkeys = <><span /><button type="button" onClick={() => chooseAction(actionIndex)}>Select</button><button type="button" onClick={() => setMode("list")}>Back</button></>;
  } else {
    title = `Assign to ${activeKey}`;
    body = contacts === null ? <p className="speed-dial-note" role="status">Loading contacts…</p>
      : contacts.length === 0 ? <p className="speed-dial-note" role="status">No contacts with a phone number.</p>
      : <div className="speed-dial-picker">
        <p className={`speed-dial-search ${typed ? "has-query" : ""}`} data-testid="speed-dial-search">
          <span aria-hidden="true">{"\u2315"}</span>{typed || "Type a name"}
        </p>
        <div className="alphabet-list-region speed-dial-picker__region">
          <ul className="speed-dial-list speed-dial-picker__list" ref={pickerListRef} aria-label="Contacts">
            {visibleContacts.map((contact, index) => <li key={contact.id ?? `${contact.name}-${contact.number}-${index}`} data-alphabet-row>
              <button type="button" ref={rowRef(index === pickIndex)} data-testid="speed-dial-contact"
                className={`lcd-list-row speed-dial-row ${index === pickIndex ? "is-selected" : ""}`} onClick={() => pickContact(contact)}>
                <span className="speed-dial-row__name">{contact.name}</span>
              </button>
            </li>)}
            {!visibleContacts.length && <li className="speed-dial-note" role="status">No matches</li>}
          </ul>
          {!typed && <AlphabetRail items={visibleContacts} getLabel={contactLabel} scrollRef={pickerListRef} onJump={setPickIndex} />}
        </div>
      </div>;
    softkeys = <>{typed ? <button type="button" onClick={() => handleKey("DELETE")}>Clear</button> : <span />}<button type="button" onClick={() => pickContact(visibleContacts[pickIndex])}>Assign</button><button type="button" onClick={leavePicker}>Back</button></>;
  }

  return <section className="lcd-screen lcd-list-screen speed-dial-screen" data-testid="screen-speed-dial" data-mode={mode}>
    <MiniscreenClock currentTime={currentTime} />
    <h2 className="customization-heading">{title}</h2>
    <div className="speed-dial-body">{body}</div>
    {message && mode === "list" && <p className="speed-dial-message" role="status">{message}</p>}
    <footer className="lcd-list-softkeys">{softkeys}</footer>
  </section>;
});

export default SpeedDialFeature;
