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
    updatedAt: 0,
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

  function storeSession(json, body) {
    if (!json || !json.session) return;
    state.session = json.session;
    state.updatedAt = Date.now();
    state.sessionId = sessionIdFromBody(body) || state.sessionId;
  }

  window.fetch = function (input, init) {
    var url = requestUrl(input);
    var isSessionRead = url.indexOf('/widgetGetSession') !== -1;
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
                storeSession(json, body);
              });
            });
        })
        .catch(function () {});
    }

    return responsePromise;
  };

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.channel !== CHANNEL || data.type !== 'getSession') return;

    reply(data.requestId, {
      ok: Boolean(state.session),
      ...(state.session ? { session: state.session } : {}),
      ...(state.sessionId ? { sessionId: state.sessionId } : {}),
      ...(state.updatedAt ? { updatedAt: state.updatedAt } : {}),
      ...(!state.session ? { reason: 'not-captured' } : {}),
    });
  });
})();
