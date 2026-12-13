/*
 * Gemini Enterprise session bridge (MAIN world).
 *
 * The SPA fetches the complete conversation from
 * POST .../widgetGetSession. Voyager's export normally has to scroll and
 * reconstruct the transcript from mounted turns. This bridge captures the
 * app's own request/response so the content script can read the session
 * directly, without extra auth headers or a second network request.
 *
 * The captured response stays in this closure. The isolated content script
 * asks for it over a postMessage channel and receives the session JSON only.
 */
(function () {
  'use strict';

  if (window.__gvEnterpriseSessionBridge) return;
  window.__gvEnterpriseSessionBridge = true;

  var CHANNEL = 'gv-enterprise-session-bridge';
  var state = {
    session: null,
    sessionId: '',
    pathname: '',
  };
  var originalFetch = window.fetch;

  function requestUrl(input) {
    if (typeof input === 'string') return input;
    if (input && typeof input.url === 'string') return input.url;
    return '';
  }

  function readRequestBody(input, init) {
    try {
      if (init && typeof init.body === 'string') return Promise.resolve(init.body);
      if (input && typeof input.clone === 'function') {
        return input
          .clone()
          .text()
          .catch(function () {
            return null;
          });
      }
    } catch (error) {}
    return Promise.resolve(null);
  }

  function sessionIdFromBody(body) {
    if (!body) return '';
    try {
      var parsed = JSON.parse(body);
      return parsed && parsed.getSessionRequest && typeof parsed.getSessionRequest.name === 'string'
        ? parsed.getSessionRequest.name
        : '';
    } catch (error) {
      return '';
    }
  }

  function reply(requestId, payload) {
    try {
      window.postMessage(
        Object.assign({ channel: CHANNEL, type: 'session', requestId: requestId }, payload),
        window.location.origin,
      );
    } catch (error) {}
  }

  function storeSession(json, body, pathname) {
    if (!json || !json.session || pathname !== window.location.pathname) return;
    state.session = json.session;
    state.sessionId = sessionIdFromBody(body);
    state.pathname = pathname;
    publishTurnInfo();
  }

  // The action row only needs per-turn attribution; never broadcast the transcript.
  function publishTurnInfo() {
    var session = state.session;
    if (!session || state.pathname !== window.location.pathname || !Array.isArray(session.turns))
      return;
    var id = state.pathname.split('/').pop();
    if (
      !id ||
      typeof session.name !== 'string' ||
      session.name.split('/').pop() !== id ||
      (state.sessionId && state.sessionId.split('/').pop() !== id)
    )
      return;
    var turns = [];
    for (var turn of session.turns) {
      if (!turn || typeof turn.turnId !== 'string' || !turn.detailedAssistAnswer) continue;
      var model = turn.queryConfig?.['google.discoveryengine.googleapis.com.Assistant.model_id'];
      var replies = turn.detailedAssistAnswer.replies;
      var times = Array.isArray(replies)
        ? replies.map((r) => Date.parse(r?.createTime)).filter(Number.isFinite)
        : [];
      var span = times.length > 1 ? times[times.length - 1] - times[0] : 0;
      // Session creation can follow all replies. Only the last segment describes its own time.
      var last = Array.isArray(replies) ? replies[replies.length - 1]?.createTime : null;
      var lastReplyAt =
        typeof last === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(last)
          ? Date.parse(last)
          : NaN;
      turns.push({
        id: turn.turnId,
        model: typeof model === 'string' ? model : '',
        spanMs: span,
        ...(Number.isFinite(lastReplyAt) ? { lastReplyAt } : {}),
      });
    }
    window.postMessage(
      { channel: CHANNEL, type: 'turnInfo', pathname: state.pathname, turns: turns },
      window.location.origin,
    );
  }

  window.fetch = function (input, init) {
    var url = requestUrl(input);
    var isSessionRead = url.indexOf('/widgetGetSession') !== -1;
    var pathname = isSessionRead ? window.location.pathname : '';
    var bodyPromise = isSessionRead ? readRequestBody(input, init) : null;
    var responsePromise = originalFetch.apply(this, arguments);

    if (isSessionRead) {
      responsePromise
        .then(function (response) {
          return response
            .clone()
            .json()
            .then(function (json) {
              return bodyPromise.then(function (body) {
                storeSession(json, body, pathname);
              });
            });
        })
        .catch(function () {});
    }

    return responsePromise;
  };

  window.addEventListener('message', function (event) {
    if (event.source !== window || event.origin !== window.location.origin) return;
    var data = event.data;
    if (data?.channel === CHANNEL && data.type === 'getTurnInfo') {
      publishTurnInfo();
      return;
    }
    if (
      !data ||
      data.channel !== CHANNEL ||
      data.type !== 'getSession' ||
      typeof data.requestId !== 'string'
    )
      return;

    if (!state.session || state.pathname !== window.location.pathname) {
      reply(data.requestId, { ok: false, reason: 'not-captured' });
      return;
    }

    reply(data.requestId, {
      ok: true,
      session: state.session,
      pathname: state.pathname,
      ...(state.sessionId ? { sessionId: state.sessionId } : {}),
    });
  });
})();
