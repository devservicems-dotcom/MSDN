const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

/** Monthly creator ranking based only on recorded, server-created gift events. */
export function buildLiveCreatorRanking(livesValue, giftsValue, now = Date.now()) {
  const date = new Date(now);
  const monthStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const lives = object(livesValue);
  const totals = new Map();

  for (const [liveId, entries] of Object.entries(object(giftsValue))) {
    for (const [giftId, raw] of Object.entries(object(entries))) {
      const gift = object(raw);
      const hostUid = String(gift.hostUid || '');
      const createdAt = Number(gift.createdAt) || 0;
      const hostGain = Math.max(0, Math.floor(Number(gift.hostGain) || 0));
      if (!hostUid || createdAt < monthStart || createdAt > now || hostGain <= 0) continue;

      const live = object(lives[liveId]);
      const current = totals.get(hostUid) || {
        uid: hostUid,
        name: String(live.hostName || gift.hostName || hostUid).slice(0, 100),
        gifts: 0,
        earnings: 0,
        liveIds: new Set(),
        lastGiftAt: 0,
      };
      current.gifts += 1;
      current.earnings += hostGain;
      current.liveIds.add(liveId);
      current.lastGiftAt = Math.max(current.lastGiftAt, createdAt);
      totals.set(hostUid, current);
    }
  }

  return [...totals.values()]
    .map(({ liveIds, ...row }) => ({ ...row, liveCount: liveIds.size, periodStart: monthStart }))
    .sort((a, b) => b.earnings - a.earnings || b.gifts - a.gifts || a.uid.localeCompare(b.uid))
    .slice(0, 50)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}
