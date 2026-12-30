// Le tableau de bord ne doit jamais déclarer Push « prêt » sur une simple configuration partielle.
export function isPushConfigurationReady(state = {}) {
  return state.vapidConfigured === true
    && state.keyPairMatches === true
    && state.memberUrlConfigured === true
    && state.sameKeys === true
    && state.memberKeyPairMatches === true
    && state.memberSubjectConfigured === true
    && state.sameSubject === true
    && state.sameShopKeys === true
    && state.sameDeliveryKeys === true;
}
