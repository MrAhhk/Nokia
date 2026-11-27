const sameIds = (left, right) => {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
};

const sameSchedule = (a, b) => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Boolean(a.enabled) === Boolean(b.enabled)
    && (a.preset || 'off') === (b.preset || 'off')
    && (a.startMinutes ?? 540) === (b.startMinutes ?? 540)
    && (a.endMinutes ?? 1020) === (b.endMinutes ?? 1020)
    && Boolean(a.scheduledSession) === Boolean(b.scheduledSession);
};

export const sameDumbModeSnapshot = (left, right) => {
  if (left === right) return true;
  if (!left || !right || left.revision !== right.revision) return false;
  return left.state === right.state
    && (left.inventoryRevision || 0) === (right.inventoryRevision || 0)
    && (left.completedSessions || 0) === (right.completedSessions || 0)
    && left.active === right.active
    && left.enforcementAvailable === right.enforcementAvailable
    && left.accessibilityAvailable === right.accessibilityAvailable
    && left.defaultLauncherAvailable === right.defaultLauncherAvailable
    && left.notificationBlockingAvailable === right.notificationBlockingAvailable
    && left.error === right.error
    && left.unlockMethod === right.unlockMethod
    && left.hasSavedSelection === right.hasSavedSelection
    && left.storageUnavailableBlock === right.storageUnavailableBlock
    && sameSchedule(left.schedule, right.schedule)
    && sameIds(left.savedIds || [], right.savedIds || [])
    && sameIds(left.blockedIds, right.blockedIds)
    && sameIds(left.mandatoryIds, right.mandatoryIds);
};

export const olderDumbModeSnapshot = (value, current) => Boolean(current && (
  value.revision < current.revision
  || (value.revision === current.revision && (value.inventoryRevision || 0) < (current.inventoryRevision || 0))
));
