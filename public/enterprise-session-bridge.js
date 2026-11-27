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
    request: null,
  };
  var waiters = new Map();
  var originalFetch = window.fetch;

  function requestUrl(input) {
    if (typeof input === 'string') return input;
    if (input && typeof input.url === 'string') return input.url;
    return '';
  }

  function requestHeaders(input, init) {
    try {
      var headers = new Headers((init && init.headers) || (input && input.headers) || {});
      var out = {};
      headers.forEach(function (value, key) {
        out[key] = value;
      });
      return out;
    } catch (error) {
      return {};
    }
  }

  function responseHeaders(headers) {
    var out = {};
    try {
      headers.forEach(function (value, key) {
        out[key] = value;
      });
    } catch (error) {}
    return out;
  }

  function readRequestBody(input, init) {
    try {
      if (init && typeof init.body === 'string') return Promise.resolve(init.body);
      if (input && typeof input.clone === 'function') return input.clone().text();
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
        Object.assign(
          { channel: CHANNEL, type: 'session', requestId: requestId },
          payload,
        ),
        window.location.origin,
      );
    } catch (error) {}
  }

  function flushWaiters() {
    if (!state.session) return;
    waiters.forEach(function (respond) {
      respond();
    });
    waiters.clear();
  }

  function storeSession(json, request) {
    if (!json || !json.session) return false;
    state.session = json.session;
    state.updatedAt = Date.now();
    if (request) {
      state.request = request;
      state.sessionId = sessionIdFromBody(request.body) || state.sessionId;
    }
    flushWaiters();
    return true;
  }

  function replayCapturedRequest() {
    if (!state.request || typeof originalFetch !== 'function') return Promise.resolve(false);
    var headers = {};
    Object.keys(state.request.headers || {}).forEach(function (key) {
      var lower = key.toLowerCase();
      if (
        lower === 'content-length' ||
        lower === 'host' ||
        lower === 'connection' ||
        lower === 'cookie'
      ) {
        return;
      }
      headers[key] = state.request.headers[key];
    });
    return originalFetch(state.request.url, {
      method: state.request.method || 'POST',
      headers: headers,
      body: state.request.body || undefined,
      credentials: 'include',
    })
      .then(function (response) {
        return response.json();
      })
      .then(function (json) {
        return storeSession(json, state.request);
      })
      .catch(function () {
        return false;
      });
  }

  window.fetch = function (input, init) {
    var url = requestUrl(input);
    var isSessionRead = url.indexOf('/widgetGetSession') !== -1;
    var method = (init && init.method) || (input && input.method) || 'GET';
    var headers = isSessionRead ? requestHeaders(input, init) : null;
    var bodyPromise = isSessionRead ? readRequestBody(input, init) : null;
    var responsePromise = originalFetch.apply(this, arguments);

    if (isSessionRead) {
      var requestBody = null;
      bodyPromise
        .then(function (body) {
          requestBody = {
            url: url,
            method: method,
            headers: headers,
            body: body,
          };
        })
        .catch(function () {});
      responsePromise
        .then(function (response) {
          return response
            .clone()
            .json()
            .then(function (json) {
              return bodyPromise.then(function (body) {
                var request = {
                  url: url,
                  method: method,
                  headers: headers,
                  body: body,
                };
                storeSession(json, request);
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

    var requestId = data.requestId;
    var respond = function () {
      reply(requestId, {
        ok: Boolean(state.session),
        ...(state.session ? { session: state.session } : {}),
        ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        ...(state.updatedAt ? { updatedAt: state.updatedAt } : {}),
        ...(!state.session ? { reason: 'not-captured' } : {}),
      });
    };

    if (state.session) {
      respond();
      return;
    }

    waiters.set(requestId, respond);
    replayCapturedRequest().then(function (stored) {
      if (!stored) {
        var waiter = waiters.get(requestId);
        if (waiter) {
          waiters.delete(requestId);
          reply(requestId, { ok: false, reason: 'not-captured' });
        }
      }
    });
  });
})();
