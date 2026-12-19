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
  var liveSessions = Object.create(null);
  var originalFetch = window.fetch;
  var ROUTE = /^(\/u\/\d+\/[^/]+\/home\/cid\/[^/]+)(?:\/r\/session\/([^/]+))?\/?$/;
  var REPLY_TIME = /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/;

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

  function parseRoute(pathname) {
    var match = ROUTE.exec(pathname || '');
    return match ? { scope: match[1], session: match[2] || '' } : null;
  }

  function lastSegment(value) {
    return typeof value === 'string' ? value.split('/').pop() : '';
  }

  function replyTime(raw) {
    return typeof raw === 'string' && REPLY_TIME.test(raw) ? Date.parse(raw) : NaN;
  }

  function streamRequestInfo(body) {
    if (!body) return null;
    try {
      var parsed = JSON.parse(body);
      if (!parsed || typeof parsed !== 'object') return null;
      var request =
        parsed.streamAssistRequest && typeof parsed.streamAssistRequest === 'object'
          ? parsed.streamAssistRequest
          : parsed;
      return {
        session: typeof request.session === 'string' ? request.session : '',
        model:
          request.assistGenerationConfig &&
          typeof request.assistGenerationConfig.modelId === 'string'
            ? request.assistGenerationConfig.modelId
            : '',
      };
    } catch (error) {
      return null;
    }
  }

  function liveEntry(scope, sessionId) {
    var key = scope + '\n' + sessionId;
    var entry = liveSessions[key];
    if (!entry) {
      entry = { byId: Object.create(null), order: [] };
      liveSessions[key] = entry;
    }
    return entry;
  }

  function sameTurn(a, b) {
    return (
      !!a &&
      a.id === b.id &&
      a.model === b.model &&
      a.spanMs === b.spanMs &&
      a.lastReplyAt === b.lastReplyAt
    );
  }

  function publishCapture(capture) {
    if (!capture.scope || !capture.sessionId || !capture.turnId) return;
    var times = capture.times;
    var span = times.length > 1 ? times[times.length - 1] - times[0] : 0;
    var lastReplyAt = replyTime(capture.lastReplyRaw);
    var record = {
      id: capture.turnId,
      model: capture.model || '',
      spanMs: span,
      ...(Number.isFinite(lastReplyAt) ? { lastReplyAt: lastReplyAt } : {}),
    };
    var entry = liveEntry(capture.scope, capture.sessionId);
    if (sameTurn(entry.byId[capture.turnId], record)) return;
    if (!entry.byId[capture.turnId]) entry.order.push(capture.turnId);
    entry.byId[capture.turnId] = record;
    publishTurnInfo();
  }

  function processStreamSnapshot(text, capture) {
    var trimmed = String(text || '').trim();
    if (!trimmed || trimmed.charAt(0) !== '[') return;
    var lastChar = trimmed.charAt(trimmed.length - 1);
    if (lastChar !== '}' && lastChar !== ']') return;
    var items;
    try {
      items = JSON.parse(lastChar === ']' ? trimmed : trimmed + ']');
    } catch (error) {
      return;
    }
    if (!Array.isArray(items)) return;
    var changed = false;
    for (var item of items) {
      var response = item && item.streamAssistResponse;
      if (!response || response.keepalive) continue;
      var sessionInfo = response.sessionInfo;
      if (sessionInfo && typeof sessionInfo === 'object') {
        var sid = lastSegment(sessionInfo.session);
        if (sid && sid !== capture.sessionId) {
          capture.sessionId = sid;
          changed = true;
        }
        if (sessionInfo.turnId != null && String(sessionInfo.turnId) !== '') {
          var turnId = String(sessionInfo.turnId);
          if (turnId !== capture.turnId) {
            capture.turnId = turnId;
            changed = true;
          }
        }
      }
      var responseModel =
        response.queryConfig?.['google.discoveryengine.googleapis.com.Assistant.model_id'];
      if (!capture.model && typeof responseModel === 'string' && responseModel) {
        capture.model = responseModel;
        changed = true;
      }
      var replies =
        response.answer && Array.isArray(response.answer.replies) ? response.answer.replies : null;
      if (!replies) continue;
      for (var reply of replies) {
        if (!reply || typeof reply !== 'object') continue;
        var createRaw = reply.createTime;
        var parsed = Date.parse(createRaw);
        if (typeof createRaw !== 'string' || !Number.isFinite(parsed)) continue;
        var key = (typeof reply.replyId === 'string' ? reply.replyId : '') + '|' + createRaw;
        if (capture.timeKeys[key]) continue;
        capture.timeKeys[key] = true;
        capture.times.push(parsed);
        changed = true;
      }
      if (replies.length > 0) {
        var last = replies[replies.length - 1];
        var lastRaw = last && typeof last.createTime === 'string' ? last.createTime : null;
        if (lastRaw !== capture.lastReplyRaw) {
          capture.lastReplyRaw = lastRaw;
          changed = true;
        }
      }
    }
    if (changed) publishCapture(capture);
  }

  function consumeStreamResponse(response, capture) {
    var clone;
    try {
      clone = response.clone();
    } catch (error) {
      return;
    }
    var reader =
      typeof TextDecoder === 'function' &&
      clone &&
      clone.body &&
      typeof clone.body.getReader === 'function'
        ? clone.body.getReader()
        : null;
    if (reader) {
      var decoder = new TextDecoder('utf-8');
      var text = '';
      function pump() {
        return reader.read().then(function (result) {
          if (result.done) {
            text += decoder.decode();
            processStreamSnapshot(text, capture);
            return;
          }
          var chunk = result.value;
          text += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
          processStreamSnapshot(text, capture);
          return pump();
        });
      }
      pump().catch(function () {});
      return;
    }
    if (clone && typeof clone.text === 'function') {
      clone
        .text()
        .then(function (text) {
          processStreamSnapshot(text, capture);
        })
        .catch(function () {});
    }
  }

  function captureStream(responsePromise, bodyPromise, pathname) {
    var route = parseRoute(pathname);
    if (!route) return;
    var capture = {
      scope: route.scope,
      sessionId: route.session,
      turnId: '',
      model: '',
      times: [],
      timeKeys: Object.create(null),
      lastReplyRaw: null,
    };
    responsePromise
      .then(function (response) {
        if (response) consumeStreamResponse(response, capture);
      })
      .catch(function () {});
    bodyPromise
      .then(function (body) {
        var info = streamRequestInfo(body);
        if (!info) return;
        if (!capture.sessionId && info.session) capture.sessionId = lastSegment(info.session);
        if (!capture.model && info.model) capture.model = info.model;
        if (capture.turnId) publishCapture(capture);
      })
      .catch(function () {});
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

  function savedTurnInfo(turn) {
    var model = turn.queryConfig?.['google.discoveryengine.googleapis.com.Assistant.model_id'];
    var replies = turn.detailedAssistAnswer.replies;
    var times = Array.isArray(replies)
      ? replies.map((r) => Date.parse(r?.createTime)).filter(Number.isFinite)
      : [];
    var span = times.length > 1 ? times[times.length - 1] - times[0] : 0;
    // Session creation can follow all replies. Only the last segment describes its own time.
    var last = Array.isArray(replies) ? replies[replies.length - 1]?.createTime : null;
    var lastReplyAt = replyTime(last);
    return {
      id: turn.turnId,
      model: typeof model === 'string' ? model : '',
      spanMs: span,
      ...(Number.isFinite(lastReplyAt) ? { lastReplyAt } : {}),
    };
  }

  // The action row only needs per-turn attribution; never broadcast the transcript.
  function publishTurnInfo() {
    var current = window.location.pathname;
    var session = state.session;
    var savedValid = false;
    var turns = [];
    if (session && state.pathname === current && Array.isArray(session.turns)) {
      var id = state.pathname.split('/').pop();
      if (
        id &&
        typeof session.name === 'string' &&
        session.name.split('/').pop() === id &&
        (!state.sessionId || state.sessionId.split('/').pop() === id)
      ) {
        savedValid = true;
        for (var turn of session.turns) {
          if (!turn || typeof turn.turnId !== 'string' || !turn.detailedAssistAnswer) continue;
          turns.push(savedTurnInfo(turn));
        }
      }
    }
    var route = parseRoute(current);
    var live = route && route.session ? liveSessions[route.scope + '\n' + route.session] : null;
    if (live) {
      var savedById = Object.create(null);
      for (var i = 0; i < turns.length; i++) {
        if (!(turns[i].id in savedById)) savedById[turns[i].id] = i;
      }
      for (var turnId of live.order) {
        var info = live.byId[turnId];
        if (!info) continue;
        if (savedValid && turnId in savedById) {
          var saved = turns[savedById[turnId]];
          turns[savedById[turnId]] = {
            id: saved.id,
            model: info.model || saved.model,
            spanMs: info.spanMs > saved.spanMs ? info.spanMs : saved.spanMs,
            ...(Number.isFinite(info.lastReplyAt)
              ? { lastReplyAt: info.lastReplyAt }
              : Number.isFinite(saved.lastReplyAt)
                ? { lastReplyAt: saved.lastReplyAt }
                : {}),
          };
        } else {
          turns.push(info);
        }
      }
    } else if (!savedValid) {
      return;
    }
    if (!savedValid && turns.length === 0) return;
    window.postMessage(
      {
        channel: CHANNEL,
        type: 'turnInfo',
        pathname: savedValid ? state.pathname : current,
        turns: turns,
      },
      window.location.origin,
    );
  }

  window.fetch = function (input, init) {
    var url = requestUrl(input);
    var isSessionRead = url.indexOf('/widgetGetSession') !== -1;
    var isStreamAssist =
      url.indexOf('/widgetStreamAssist') !== -1 ||
      url.indexOf('/widgetStreamPrivateSessionAssist') !== -1;
    var pathname = isSessionRead || isStreamAssist ? window.location.pathname : '';
    var bodyPromise = isSessionRead || isStreamAssist ? readRequestBody(input, init) : null;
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
    if (isStreamAssist) captureStream(responsePromise, bodyPromise, pathname);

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
